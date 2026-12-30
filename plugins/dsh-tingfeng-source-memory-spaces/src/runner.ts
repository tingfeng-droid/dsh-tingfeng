import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MEMORY_SPACE_ID_PATTERN, MNEMON_ACTIVE_STORE_FILE, type JsonValue } from './contracts.ts'
import type { ResolvedMemorySpacesConfig as ResolvedConfig } from './config.ts'
import { ProcessError, runProcess, type ProcessFailureReason, type ProcessOptions, type ProcessRunner } from './providers/process.ts'
import { withMemoryStorageLock } from 'dsh-tingfeng/extension-sdk'
import { findMnemonCommand, isMnemonExecutable, mnemonNpmPackageVersion, resolveMnemonInvocation, type CommandDiscoveryOptions } from './native-cli.ts'
import { DISABLED_EMBEDDING_ENDPOINT } from './defaults.ts'
import { nativeDatabasePath, nativeExactContentMatches, nativeReadContents } from './native-sqlite.ts'

/** Why a CLI call failed where callers act on the cause; a call that ran and exited non-zero carries none. */
export type MnemonCliFailure = ProcessFailureReason | 'no-database' | 'crash'

export class MnemonCliError extends Error {
  constructor(message: string, readonly reason?: MnemonCliFailure) {
    super(message)
    this.name = 'MnemonCliError'
  }
}

export interface MnemonRunOptions {
  signal?: AbortSignal
  globalFlags?: boolean
  store?: string
  /** Output cap for this call. Whole-store reads raise it; everything else keeps the 2 MiB default. */
  maxOutputBytes?: number
  /** Time limit for this call instead of the configured one, for work that grows with a Store. */
  timeoutMs?: number
  /**
   * Database file the call needs, checked once the call holds the storage lock: Mnemon creates
   * the Store it opens, so a space removed while the call waited is not created again (#392).
   */
  database?: string
  /** Run this call under the exclusive storage lock even if its subcommand is otherwise lock-free (a step inside a write operation). */
  exclusive?: boolean
}

export interface MnemonTextCommand {
  args: readonly string[]
  options?: MnemonRunOptions
}

export interface MnemonRunner {
  readonly command: string
  readonly commandFound: boolean
  runJson(args: readonly string[], options?: MnemonRunOptions): Promise<JsonValue>
  runText(args: readonly string[], options?: MnemonRunOptions): Promise<string>
  /** Run related CLI commands consecutively without allowing queued work between them. */
  runTextBatch(commands: readonly MnemonTextCommand[]): Promise<string[]>
  effectiveDataDir(): string
  /** Read Mnemon's persisted active-file selection, ignoring config and environment overrides. */
  persistedStore(): string
  effectiveStore(): string
  /** Whether DSH manages embeddings for this Source (false means vectors are explicitly off). */
  embeddingEnabled?(): boolean
  /** Exact byte-for-byte content lookup against a read-only snapshot of one Store. */
  exactContentMatches?(store: string, contents: readonly string[], signal?: AbortSignal): Promise<Map<string, { id: string; content: string }>>
  /** Full contents by id against a read-only snapshot of one Store. */
  readContents?(store: string, ids: readonly string[], signal?: AbortSignal): Promise<Map<string, string>>
}

/** Pure-read subcommands (each verified with `--readonly` on Mnemon 0.2.10) open a snapshot and take no store lock. */
const READONLY_SUBCOMMANDS = new Set(['recall', 'search', 'show', 'related', 'status', 'viz'])
const GLOBAL_FLAGS_WITH_VALUE = new Set(['--data-dir', '--store'])

function commandPosition(args: readonly string[]): { index: number; command: string } | undefined {
  let index = 0
  while (index < args.length) {
    const token = args[index]!
    if (token === '--') { index += 1; break }
    if (!token.startsWith('-')) break
    index += GLOBAL_FLAGS_WITH_VALUE.has(token) ? 2 : 1
  }
  const command = args[index]
  return command === undefined ? undefined : { index, command }
}

function isReadOnlyInvocation(args: readonly string[]): boolean {
  if (args.includes('--readonly')) {
    const position = commandPosition(args)
    return position !== undefined && READONLY_SUBCOMMANDS.has(position.command)
  }
  const position = commandPosition(args)
  if (position === undefined) return false
  if (READONLY_SUBCOMMANDS.has(position.command)) return true
  return position.command === 'embed' && args.includes('--status')
}

/** Insert the global `--readonly` flag directly before a pure-read subcommand. */
function withReadonlyFlag(args: readonly string[]): string[] {
  if (args.includes('--readonly')) return [...args]
  const position = commandPosition(args)
  if (position === undefined) return [...args]
  const readOnly = READONLY_SUBCOMMANDS.has(position.command) || (position.command === 'embed' && args.includes('--status'))
  if (!readOnly) return [...args]
  return [...args.slice(0, position.index), '--readonly', ...args.slice(position.index)]
}

/** Bounds concurrent read-only CLI processes; writes never pass through this gate. */
class ConcurrentReadGate {
  private active = 0
  private readonly waiting: Array<() => void> = []
  constructor(private readonly maximum: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maximum) await new Promise<void>(resolve => this.waiting.push(resolve))
    this.active += 1
    try {
      return await task()
    } finally {
      this.active -= 1
      this.waiting.shift()?.()
    }
  }
}

const EMBEDDING_ENVIRONMENT_KEYS = new Set(['MNEMON_EMBED_ENDPOINT', 'MNEMON_EMBED_MODEL', 'MNEMON_EMBED_API_KEY', 'MNEMON_EMBED_PROTOCOL'])
const VERSION_PROBE_TIMEOUT_MS = 3_000
const UPGRADE_CLI_HINT = 'Upgrade @mnemon-dev/mnemon (npm install -g @mnemon-dev/mnemon@latest) or point MNEMON_CLI_PATH or mnemon.cliPath to a working binary.'

/** Windows NTSTATUS codes a crashing native CLI commonly reports as its process exit code. */
const WINDOWS_NTSTATUS_NAMES = new Map<number, string>([
  [0xC0000005, 'STATUS_ACCESS_VIOLATION'],
  [0xC000001D, 'STATUS_ILLEGAL_INSTRUCTION'],
  [0xC000007B, 'STATUS_INVALID_IMAGE_FORMAT'],
  [0xC00000FD, 'STATUS_STACK_OVERFLOW'],
  [0xC0000135, 'STATUS_DLL_NOT_FOUND'],
  [0xC0000139, 'STATUS_ENTRYPOINT_NOT_FOUND'],
  [0xC0000142, 'STATUS_DLL_INIT_FAILED'],
  [0xC0000409, 'STATUS_STACK_BUFFER_OVERRUN'],
])

/** Decode a signed 32-bit Windows exit code into NTSTATUS hex, with a known name when recognized. */
export function windowsNtStatus(exitCode: number | null): { hex: string; name?: string } | undefined {
  if (exitCode === null || !Number.isInteger(exitCode)) return undefined
  if (exitCode >= 0 && exitCode < 0xC0000000) return undefined
  if (exitCode < 0 && (exitCode < -0x40000000 || exitCode > -0x30000001)) return undefined
  const code = exitCode >>> 0
  if (code < 0xC0000000 || code > 0xCFFFFFFF) return undefined
  const hex = `0x${code.toString(16).toUpperCase().padStart(8, '0')}`
  const name = WINDOWS_NTSTATUS_NAMES.get(code)
  return name === undefined ? { hex } : { hex, name }
}

export function parseCliVersion(stdout: string): string | undefined {
  const first = stdout.trim().split(/\r?\n/u)[0]?.trim()
  if (first === undefined || first === '') return undefined
  const version = first.replace(/^mnemon version\s+/iu, '').trim()
  return /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(version) ? version.replace(/^v/u, '') : undefined
}

function singleLineExcerpt(value: string, maxChars = 200): string {
  const line = value.split(/\r?\n/u).map(part => part.trim()).find(part => part !== '') ?? ''
  return line.length <= maxChars ? line : `${line.slice(0, maxChars - 1)}…`
}

/** Describe how a CLI process ended: a POSIX signal or a Windows NTSTATUS both count as a crash. */
function formatExitSummary(exitCode: number | null, signal?: NodeJS.Signals | null): { summary: string; crashed: boolean } {
  if (signal !== undefined && signal !== null) return { summary: `signal ${signal}`, crashed: true }
  const ntStatus = windowsNtStatus(exitCode)
  if (ntStatus !== undefined) {
    const decoded = ntStatus.name === undefined ? ntStatus.hex : `${ntStatus.hex} ${ntStatus.name}`
    return { summary: `exit ${String(exitCode)} (${decoded})`, crashed: true }
  }
  if (exitCode === null) return { summary: 'no exit code', crashed: true }
  return { summary: `exit ${String(exitCode)}`, crashed: false }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new MnemonCliError(`mnemon command aborted: ${String(signal.reason ?? 'cancelled')}`, 'aborted')
}

function formatCliIdentity(command: string, version?: string): string {
  return version === undefined ? `CLI: ${JSON.stringify(command)}` : `CLI: ${JSON.stringify(command)}, version ${version}`
}

const VALUE_FLAGS = new Set(['--data-dir', '--store'])

function cliCommandName(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (VALUE_FLAGS.has(arg)) {
      index += 1
      continue
    }
    if (!arg.startsWith('-')) return arg
  }
  return undefined
}

/**
 * Explain a CLI call that produced no result. Only a failed launch means the
 * executable is missing or unusable, so only that case carries the install
 * hint; a timeout, a cancellation or an oversized output names its own cause.
 */
function processFailureMessage(error: unknown, args: readonly string[]): string {
  const detail = error instanceof Error ? error.message : String(error)
  const reason = error instanceof ProcessError ? error.reason : 'launch'
  const command = cliCommandName(args)
  if (reason === 'output-limit') return `mnemon ${command ?? 'command'} stopped: ${detail.replace(/^mnemon /u, '')}`
  // A timeout names the command that ran out of time, such as an archive's import or a recall (#339).
  if (reason === 'timeout' && command !== undefined) return detail.replace(/^mnemon /u, `mnemon ${command} `)
  if (reason !== 'launch') return detail
  const hint = process.platform === 'win32'
    ? 'Install or repair the Mnemon CLI (the bundled optional dependency @mnemon-dev/mnemon / platform package is missing or not executable — check optional dependencies were not skipped with --omit=optional), or install the official Mnemon Windows release, ensure mnemon.exe is on PATH or under %LOCALAPPDATA%\\Programs\\mnemon, or set MNEMON_CLI_PATH or mnemon.cliPath to its absolute path.'
    : 'Install or repair the Mnemon CLI (the bundled optional dependency @mnemon-dev/mnemon platform package is missing or not executable — check optional dependencies were not skipped with --omit=optional), or ensure "mnemon" is on PATH, or set MNEMON_CLI_PATH or mnemon.cliPath.'
  return `${detail}. ${hint}`
}

/**
 * Preserve the Host environment while making saved embedding overrides authoritative.
 * With embeddings disabled, an explicit fail-fast endpoint is injected so the CLI
 * makes no vector request at all (not even a metadata probe) and never falls back to
 * an inherited endpoint or its built-in localhost default.
 */
function processEnvironment(config: ResolvedConfig): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !EMBEDDING_ENVIRONMENT_KEYS.has(key.toUpperCase())))
  if (!config.embedding.enabled || config.embedding.model.trim() === '') return { ...inherited, MNEMON_EMBED_ENDPOINT: DISABLED_EMBEDDING_ENDPOINT }
  return {
    ...inherited,
    MNEMON_EMBED_ENDPOINT: config.embedding.endpoint,
    MNEMON_EMBED_MODEL: config.embedding.model,
    MNEMON_EMBED_API_KEY: config.embedding.apiKey,
    // 'auto' leaves the protocol to Mnemon's /v1 auto-detection.
    ...(config.embedding.protocol === 'auto' ? {} : { MNEMON_EMBED_PROTOCOL: config.embedding.protocol }),
  }
}

export function createRunner(config: ResolvedConfig, processRunner: ProcessRunner = runProcess, discovery: CommandDiscoveryOptions = {}): MnemonRunner {
  // Installation can change while DSH stays running. Status and execution
  // must resolve the same current executable, not a boot-time availability flag.
  const currentCommand = (): string => findMnemonCommand(config, discovery) ?? config.cliPath ?? 'mnemon'
  // Mnemon 0.1.2 runs store migrations while opening the database. Serializing
  // CLI processes prevents parallel status/viz calls during WebUI mount from
  // racing that migration and surfacing a transient SQLITE_BUSY error.

  const globalArgs = (store?: string): string[] => {
    const args = ['--data-dir', effectiveDataDir()]
    if (store !== undefined) args.push('--store', store)
    else if (config.store !== undefined) args.push('--store', config.store)
    return args
  }
  // resolveMemorySpacesConfig always yields a custom scope with an absolute dataDir.
  const effectiveDataDir = (): string => config.dataDir!
  const persistedStore = (): string => {
    const active = join(effectiveDataDir(), MNEMON_ACTIVE_STORE_FILE)
    if (existsSync(active)) {
      try {
        const value = readFileSync(active, 'utf8').trim()
        if (MEMORY_SPACE_ID_PATTERN.test(value)) return value
      } catch {
        // Fall through to Mnemon's own default.
      }
    }
    return 'default'
  }
  const launch = async (
    args: readonly string[],
    options: MnemonRunOptions = {},
  ): Promise<string> => {
    throwIfAborted(options.signal)
    if (options.database !== undefined && !existsSync(options.database)) throw new MnemonCliError(`mnemon ${cliCommandName(args) ?? 'command'}: no database at ${options.database}`, 'no-database')
    const argv = options.globalFlags === false ? withReadonlyFlag(args) : [...globalArgs(options.store), ...withReadonlyFlag(args)]
    const environment = processEnvironment(config)
    const embeddingKey = config.embedding.apiKey
    const safeError = (message: string): string => embeddingKey ? message.replaceAll(embeddingKey, '[redacted]') : message
    const processOptions: ProcessOptions = {
      timeoutMs: options.timeoutMs ?? config.timeoutMs,
      env: environment,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.maxOutputBytes === undefined ? {} : { maxOutputBytes: options.maxOutputBytes }),
    }
    const resolvedCommand = currentCommand()
    const probeVersion = async (): Promise<{ ok: boolean; version?: string; detail?: string }> => {
      try {
        const probe = resolveMnemonInvocation(resolvedCommand, ['--version'])
        const probeOptions: ProcessOptions = {
          timeoutMs: Math.min(options.timeoutMs ?? config.timeoutMs, VERSION_PROBE_TIMEOUT_MS),
          ...(options.signal === undefined ? {} : { signal: options.signal }),
          ...(probe.env === undefined ? {} : { env: probe.env }),
        }
        const probeResult = await processRunner(probe.command, probe.args, probeOptions)
        if (probeResult.exitCode === 0) {
          const version = parseCliVersion(probeResult.stdout)
          if (version !== undefined) return { ok: true, version }
          const detail = singleLineExcerpt(safeError(probeResult.stdout || probeResult.stderr))
          return { ok: false, detail: detail === '' ? 'unrecognized version output' : detail }
        }
        const probeExit = formatExitSummary(probeResult.exitCode, probeResult.signal)
        const probeOutput = singleLineExcerpt(safeError(probeResult.stderr.trim() || probeResult.stdout.trim()))
        return {
          ok: false,
          detail: probeOutput === '' ? `--version failed with ${probeExit.summary}` : `--version failed with ${probeExit.summary}: ${probeOutput}`,
        }
      } catch (probeError) {
        const detail = singleLineExcerpt(safeError(probeError instanceof Error ? probeError.message : String(probeError)))
        return { ok: false, ...(detail === '' ? {} : { detail: `--version failed: ${detail}` }) }
      }
    }
    let result
    try {
      const invocation = resolveMnemonInvocation(resolvedCommand, argv, environment)
      result = await processRunner(invocation.command, invocation.args,
        { ...processOptions, ...(invocation.env === undefined ? {} : { env: invocation.env }) })
    } catch (error) {
      if (error instanceof ProcessError && error.exited !== undefined) await error.exited
      throw new MnemonCliError(safeError(processFailureMessage(error, args)), error instanceof ProcessError ? error.reason : 'launch')
    }
    if (result.exitCode !== 0) {
      throwIfAborted(options.signal)
      const output = safeError(result.stderr.trim() || result.stdout.trim())
      const { summary, crashed } = formatExitSummary(result.exitCode, result.signal)
      if (!crashed && output !== '') {
        throw new MnemonCliError(`mnemon ${args.join(' ')} exited ${String(result.exitCode)}: ${output}`)
      }
      const isVersionCheck = args.length === 1 && args[0] === '--version'
      const probe = isVersionCheck ? { ok: false } : await probeVersion()
      throwIfAborted(options.signal)
      const version = probe.version ?? parseCliVersion(mnemonNpmPackageVersion(resolvedCommand) ?? '')
      const identity = formatCliIdentity(resolvedCommand, version)
      const command = args[0] === 'store' ? args.join(' ') : cliCommandName(args) ?? args[0]
      if (crashed) {
        const detail = output === '' ? '' : `: ${singleLineExcerpt(output)}`
        const message = !probe.ok
          ? `mnemon ${command} failed: Mnemon CLI crashed on startup with ${summary}${detail} (${identity}). ${UPGRADE_CLI_HINT}`
          : `mnemon ${command} crashed with ${summary}${detail} (${identity}). ${UPGRADE_CLI_HINT}`
        throw new MnemonCliError(message, 'crash')
      }
      if (!probe.ok) {
        const cause = probe.detail === undefined ? `exited ${String(result.exitCode)}: no output` : `exited ${String(result.exitCode)}; ${probe.detail}`
        throw new MnemonCliError(`mnemon ${command} failed: Mnemon CLI could not start (${cause}) (${identity}). ${UPGRADE_CLI_HINT}`, 'crash')
      }
      throw new MnemonCliError(`mnemon ${command} exited ${String(result.exitCode)}: no output (${identity})`)
    }
    return result.stdout
  }

  const readGate = new ConcurrentReadGate(config.retrieval.maxConcurrentReads)
  const execute = (
    args: readonly string[],
    options: MnemonRunOptions = {},
  ): Promise<string> => {
    // Pure reads run as read-only snapshots and may overlap within the configured
    // concurrency cap; writes keep the exclusive storage lock. `--version` never
    // touches storage, and a step of a write operation may opt into the lock.
    const lockFree = options.exclusive !== true && (isReadOnlyInvocation(args) || args.includes('--version'))
    if (lockFree) return readGate.run(() => launch(args, options))
    return withMemoryStorageLock(effectiveDataDir(), () => launch(args, options))
  }

  return {
    get command() { return currentCommand() },
    get commandFound() {
      const found = findMnemonCommand(config, discovery)
      return found !== undefined && isMnemonExecutable(found)
    },
    async runJson(args, options) {
      const stdout = await execute(args, options)
      try {
        return JSON.parse(stdout) as JsonValue
      } catch {
        throw new MnemonCliError(`mnemon ${args.join(' ')} returned invalid JSON`)
      }
    },
    runText: execute,
    runTextBatch(commands) {
      return withMemoryStorageLock(effectiveDataDir(), async () => {
        const outputs: string[] = []
        for (const command of commands) outputs.push(await launch(command.args, command.options))
        return outputs
      })
    },
    effectiveDataDir() {
      return effectiveDataDir()
    },
    persistedStore() {
      return persistedStore()
    },
    effectiveStore() {
      if (config.store !== undefined) return config.store
      const fromEnvironment = process.env.MNEMON_STORE?.trim()
      if (fromEnvironment !== undefined && fromEnvironment !== '') return fromEnvironment
      return persistedStore()
    },
    embeddingEnabled() {
      return config.embedding.enabled && config.embedding.model.trim() !== ''
    },
    async exactContentMatches(store, contents, signal) {
      throwIfAborted(signal)
      return nativeExactContentMatches(nativeDatabasePath(effectiveDataDir(), store), contents)
    },
    async readContents(store, ids, signal) {
      throwIfAborted(signal)
      return nativeReadContents(nativeDatabasePath(effectiveDataDir(), store), ids)
    },
  }
}

import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

export interface ProcessResult {
  stdout: string
  stderr: string
  exitCode: number | null
  /** Signal that terminated the child, when the OS reported one (POSIX). */
  signal?: NodeJS.Signals | null
}

export interface ProcessOptions {
  signal?: AbortSignal | undefined
  timeoutMs: number
  maxOutputBytes?: number
  cwd?: string | undefined
  env?: NodeJS.ProcessEnv | undefined
  label?: string | undefined
}

export type ProcessRunner = (
  command: string,
  args: readonly string[],
  options: ProcessOptions,
) => Promise<ProcessResult>

/** Why a process did not produce a result, so callers can explain each case differently. */
export type ProcessFailureReason = 'launch' | 'timeout' | 'aborted' | 'output-limit'

export class ProcessError extends Error {
  constructor(
    message: string,
    readonly reason: ProcessFailureReason,
    readonly exited?: Promise<void>,
  ) {
    super(message)
    this.name = 'ProcessError'
  }
}

export const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024
const KILL_GRACE_MS = 1_500
const EXIT_WAIT_GRACE_MS = 500

/** Spawn without a shell, with bounded output and cooperative cancellation. */
export const runProcess: ProcessRunner = (command, args, options) => new Promise((resolve, reject) => {
  const label = options.label ?? 'mnemon'
  const child = spawn(command, [...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.env === undefined ? {} : { env: options.env }),
  })
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  let stdout = ''
  let stderr = ''
  const stdoutDecoder = new StringDecoder('utf8')
  const stderrDecoder = new StringDecoder('utf8')
  let outputBytes = 0
  let settled = false
  let killTimer: NodeJS.Timeout | undefined
  let exitTimer: NodeJS.Timeout | undefined
  let markClosed!: () => void
  const closed = new Promise<void>(resolve => { markClosed = resolve })

  const clearStopTimers = (): void => {
    if (killTimer !== undefined) {
      clearTimeout(killTimer)
      killTimer = undefined
    }
    if (exitTimer !== undefined) {
      clearTimeout(exitTimer)
      exitTimer = undefined
    }
  }
  const stop = (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      clearStopTimers()
      markClosed()
      return closed
    }
    if (killTimer === undefined) {
      try { child.kill('SIGTERM') } catch {}
      killTimer = setTimeout(() => {
        killTimer = undefined
        if (child.exitCode === null && child.signalCode === null) {
          try { child.kill('SIGKILL') } catch {}
        }
      }, KILL_GRACE_MS)
      killTimer.unref?.()
      exitTimer = setTimeout(() => {
        exitTimer = undefined
        markClosed()
      }, KILL_GRACE_MS + EXIT_WAIT_GRACE_MS)
      exitTimer.unref?.()
    }
    return closed
  }
  const finish = (error: Error | null, result?: ProcessResult): void => {
    if (settled) return
    settled = true
    clearTimeout(timeout)
    clearStopTimers()
    options.signal?.removeEventListener('abort', abort)
    if (error === null) resolve(result!)
    else reject(error)
  }
  const abort = (): void => {
    const exited = stop()
    finish(new ProcessError(`${label} command aborted: ${String(options.signal?.reason ?? 'cancelled')}`, 'aborted', exited))
  }
  const append = (target: 'stdout' | 'stderr', chunk: Buffer): void => {
    if (settled) return
    outputBytes += chunk.byteLength
    if (outputBytes > maxOutputBytes) {
      const exited = stop()
      finish(new ProcessError(`${label} output exceeded ${maxOutputBytes} bytes`, 'output-limit', exited))
      return
    }
    if (target === 'stdout') stdout += stdoutDecoder.write(chunk)
    else stderr += stderrDecoder.write(chunk)
  }

  child.stdout.on('data', (chunk: Buffer) => { append('stdout', chunk) })
  child.stderr.on('data', (chunk: Buffer) => { append('stderr', chunk) })
  child.on('error', (error) => {
    clearStopTimers()
    markClosed()
    finish(new ProcessError(`failed to launch ${label} (${JSON.stringify(command)}): ${error.message}`, 'launch'))
  })
  child.on('close', (exitCode, signal) => {
    clearStopTimers()
    markClosed()
    stdout += stdoutDecoder.end()
    stderr += stderrDecoder.end()
    finish(null, { stdout, stderr, exitCode, ...(signal === null || signal === undefined ? {} : { signal }) })
  })

  const timeout = setTimeout(() => {
    const exited = stop()
    finish(new ProcessError(`${label} did not respond within ${options.timeoutMs}ms`, 'timeout', exited))
  }, options.timeoutMs)
  if (options.signal?.aborted === true) abort()
  else options.signal?.addEventListener('abort', abort, { once: true })
})

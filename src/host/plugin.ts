import { execFileSync } from 'node:child_process'
import { findMnemonCommand, resolveMnemonInvocation } from 'dsh-tingfeng-source-memory-spaces/native-cli'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ColdIndexSync } from './cold-index-sync.ts'
import { describeEntry, parseLibrary, SUMMARY_PROMPT, updateIndex, type IndexEntry } from './cold-index.ts'
import { Context } from '@deepseek-ai/cordis'
import { Config as PlainConfig, InteractionConfig, resolveConfig, resolveInteractionConfig, type Config as MnemonConfig } from './config.ts'
import { registerCommands } from './commands.ts'
import type { DirectWriteHooks } from './direct-memory.ts'
import type { HostContextShape, HostWorkspaceRegistry } from './dsh.ts'
import { registerGuidance, setCliFallbackHintProvider } from './guidance.ts'
import { ensureCliFallbackScript } from './cli-fallback.ts'
import { createRuntimeGraph, LiveMnemonRuntime } from './runtime.ts'
import { MnemonLifecycle, taskRoute } from './lifecycle.ts'
import { registerRpc } from './rpc.ts'
import { hasNativeDirectoryPicker } from './directory-picker.ts'
import { migrateLegacyDisplayMode, registerSettingsRpc } from './settings.ts'
import { MnemonSubagentCoordinator } from './subagent.ts'
import { createStorageRoot } from './storage-root.ts'
import { ShortIdStore } from './short-ids.ts'
import { registerTools } from './tools.ts'
import { registerMemoryWriteApproval } from './write-approval.ts'
import { registerMnemonSubagentTokenUsageProjection } from './subagent-token-usage.ts'
import { provideMemoryRuntime } from '../core/runtime.ts'
import { MemoryPluginManagement } from './plugin-management.ts'
import { registerViewRpc } from './view-rpc.ts'
import { MemoryPluginInstallation } from './plugin-installation.ts'
import { MnemonRemoteService } from './remote-rpc.ts'
import { plainHostConfig, type LiveHostConfig } from './live-config.ts'
import { ProfileMnemonSettings } from './settings-service.ts'
import { dshPluginCommand, VersionUpdateManager, type DshBundleInstaller } from './version-updates.ts'

export const name = 'dsh-tingfeng'
export const provide = ['mnemonMemory']
export const inject = ['tools', 'settings', 'commands', 'agents', 'subagents']
export { LiveConfig as Config } from './live-config.ts'
export type { MnemonConfig }

/** Resolve the optional Web workspace service at call time, not plugin-mount time. */
function optionalWorkspaceRegistry(ctx: HostContextShape): HostWorkspaceRegistry {
  const current = (): HostWorkspaceRegistry | undefined => ctx.get('workspaceRegistry') as HostWorkspaceRegistry | undefined
  return {
    get: id => current()?.get(id),
    list: () => current()?.list() ?? [],
    get environments() { return current()?.environments },
  }
}

/** DSH owns assembly; this Host only wires scope, phases and user preferences. */
/**
 * The scheduled regeneration of a cold-library index, or undefined when the
 * profile did not switch it on.
 *
 * Reading the library goes through the CLI on purpose: `mnemon recall '' --basic`
 * lists every row, while the recall route answers by relevance and stops at a
 * tier, so an index built from that would quietly lose whatever ranked last.
 */
export function coldIndexSync(
  config: LiveMnemonRuntime['config'],
  dataDir: string,
  coordinator: MnemonSubagentCoordinator,
  runtime: LiveMnemonRuntime,
  shortIds: ShortIdStore | undefined,
): ColdIndexSync | undefined {
  const settings = config.indexSync
  if (!settings.enabled) return undefined
  const markers = { begin: settings.beginMarker, end: settings.endMarker }
  const collect = async (): Promise<IndexEntry[]> => {
    // Same discovery and launch mapping as every other CLI call — see the note in tools.ts cliLookup.
    const command = findMnemonCommand({ ...(config.cliPath === undefined ? {} : { cliPath: config.cliPath }) }) ?? 'mnemon'
    const argv = ['--data-dir', dataDir, 'recall', '', '--basic', '--limit', '100000', '--readonly']
    const invocation = resolveMnemonInvocation(command, argv)
    const stdout = execFileSync(invocation.command, invocation.args, {
      encoding: 'utf8',
      timeout: config.timeoutMs,
      env: { ...process.env, ...invocation.env, MNEMON_EMBED_MODEL: config.embedding.model },
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    })
    const entries = parseLibrary(stdout)
    // Fill handles for rows that predate the feature. Doing it here rather than
    // only on write is what makes a fresh install on an existing library come out
    // numbered instead of showing a column of blanks that a reader has to skip,
    // and what keeps the index from being refused for rows the table has no
    // handle for. Idempotent, so later builds cost one read and no write.
    if (shortIds !== undefined) {
      try {
        shortIds.ensure(entries.map(entry => {
          const { title } = describeEntry(entry)
          return { id: entry.id, store: entry.store, title }
        }))
      } catch (error) {
        // A damaged or unwritable table must not stop the index from being built:
        // the entries are still in the library, only their handles are missing.
        // Say so anyway — silently skipped handles surface as a column of `—` in
        // the index, and that is the only symptom a reader gets.
        console.warn(
          'dsh-tingfeng: short-id assignment failed; the index will show unnumbered rows:',
          error instanceof Error ? error.message : error,
        )
      }
    }
    return entries
  }
  const summarize = settings.summary.provider === 'ollama'
    ? async (content: string): Promise<string | undefined> => {
      const controller = new AbortController()
      const timer = setTimeout(() => { controller.abort() }, 20_000)
      timer.unref?.()
      try {
        const response = await fetch(`${settings.summary.endpoint.replace(/\/+$/u, '')}/api/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: settings.summary.model,
            prompt: SUMMARY_PROMPT(content, settings.summary.maxChars),
            stream: false,
            think: false,
          }),
          signal: controller.signal,
        })
        if (!response.ok) return undefined
        const body = await response.json() as { response?: unknown }
        return typeof body.response === 'string' ? body.response : undefined
      } catch {
        // No model, no summary: the first line still names the entry.
        return undefined
      } finally {
        clearTimeout(timer)
      }
    }
    : undefined
  void coordinator
  void runtime
  return new ColdIndexSync({
    debounceMs: settings.debounceMs,
    collect,
    markers,
    maxChars: settings.summary.maxChars,
    ...(summarize === undefined ? {} : { summarize }),
    write: entries => updateIndex(settings.targetPath.startsWith('~')
      ? join(homedir(), settings.targetPath.slice(1))
      : settings.targetPath, entries, {
      markers,
      maxDescription: settings.summary.maxChars,
      ...(summarize === undefined ? {} : { summarize }),
      // The handle column is what makes the index usable without a search
      // phrase: read Z011, type Z011, get that entry. Built from the live table
      // so a rewritten entry loses its old handle here in the same run.
      ...(shortIds === undefined ? {} : { handles: shortIds.handles() }),
    }),
    // Without this the schedule failed in total silence: `execute` swallows the
    // error by design (a memory write must not fail over the index), and nothing
    // else looked, so a file that never changed produced no line anywhere. The
    // reason still stays out of the writer's way — it only stops being invisible.
    onError: error => {
      console.warn(
        'dsh-tingfeng: cold-library index build failed; the previous index was kept:',
        error instanceof Error ? error.message : error,
      )
    },
  })
}

export function apply(rawContext: unknown, rawConfig: MnemonConfig | LiveHostConfig = {}): void {
  const ctx = rawContext as unknown as HostContextShape
  const config = plainHostConfig(rawConfig)
  const hostSettings = new ProfileMnemonSettings(ctx, rawConfig)
  registerMnemonSubagentTokenUsageProjection(ctx)
  const extensions = provideMemoryRuntime(ctx)
  const memoryPlugins = new MemoryPluginManagement(ctx, extensions, hostSettings)
  const pluginInstallation = new MemoryPluginInstallation(ctx)
  const effectiveConfig = (value: MnemonConfig) => memoryPlugins.resolveConfig(resolveConfig(value), value.memoryView ?? { entries: {} })
  const settings = hostSettings.register<MnemonConfig>('mnemon', PlainConfig, {
    base: config,
    applies: 'live',
    // Profile writes commit asynchronously. Check that the candidate composes
    // now, then build from the committed live references on volatile-update.
    validate: value => createRuntimeGraph(effectiveConfig(value), undefined, extensions).dispose(),
  })
  const runtime = new LiveMnemonRuntime(createRuntimeGraph(effectiveConfig(settings.get()), undefined, extensions), optionalWorkspaceRegistry(ctx), ctx.agents, extensions)
  const resolved = runtime.config
  ctx.effect(() => hostSettings.onUpdated((namespace, value) => {
    if (namespace === memoryPlugins.settingsNamespace) {
      runtime.swap(createRuntimeGraph(effectiveConfig(settings.get()), undefined, extensions))
      return
    }
    if (namespace !== 'mnemon') return
    runtime.swap(createRuntimeGraph(effectiveConfig(value as MnemonConfig), undefined, extensions))
  }), 'dsh-tingfeng: live runtime settings')
  ctx.effect(() => memoryPlugins.start(), 'dsh-tingfeng: plugin graph settings')
  hostSettings.register('mnemon-ui', InteractionConfig, {
    base: resolveInteractionConfig(resolved.conversationInteraction),
    applies: 'live',
  })
  // 技能管理's settings: read at every turn and review, so a change applies at once.
  ctx.effect(() => {
    let disposed = false
    const migrate = (): void => {
      if (disposed) return
      void migrateLegacyDisplayMode(hostSettings).catch(error => {
        console.warn('dsh-tingfeng: could not persist the builtin displayMode migration', error)
      })
    }
    const unsubscribe = ctx.on('settings/document-updated', ((namespace: string) => {
      if (namespace === 'mnemon') migrate()
    }) as never)
    migrate()
    return () => { disposed = true; unsubscribe() }
  }, 'dsh-tingfeng: canonical displayMode migration')
  ctx.effect(() => {
    let disposed = false
    const loader = ctx.get('loader') as { await?(): Promise<unknown> } | undefined
    void Promise.resolve(loader?.await?.()).then(async () => {
      if (disposed) return
      const catalog = await memoryPlugins.catalog()
      if (disposed) return
      await hostSettings.importLegacy(catalog.entries.filter(entry => entry.roles.includes('source')).map(entry => entry.entryId))
    }).catch(error => { console.warn('dsh-tingfeng: could not recover retained legacy settings', error) })
    return () => { disposed = true }
  }, 'dsh-tingfeng: retained settings migration')
  const coordinator: MnemonSubagentCoordinator = new MnemonSubagentCoordinator(ctx.subagents, runtime, ctx, () => {
    const taskAgentModel = runtime.config.taskAgentModel
    if (taskAgentModel.mode !== 'fixed') return undefined
    const provider = taskAgentModel.provider?.trim()
    const model = taskAgentModel.model?.trim()
    if (provider === undefined || provider === '' || model === undefined || model === '') return undefined
    return { provider, model }
  }, () => runtime.config.runtimeMemory.maintenanceMaxTokens,
  (scope, signal, operation) => lifecycle.runRuntimeMaintenanceTask(scope, signal, operation))
  let writeHooks: DirectWriteHooks = {}
  const lifecycle = new MnemonLifecycle(ctx, coordinator, runtime.config, runtime, () => writeHooks)
  ctx.effect(() => {
    const stop = lifecycle.start()
    return async () => {
      stop()
      await coordinator.dispose()
      runtime.dispose()
    }
  }, 'dsh-tingfeng.lifecycle-root()')
  ctx.effect(() => {
    const loader = ctx.get('loader') as { await?(): Promise<unknown> } | undefined
    // Built per lifecycle root, so a profile that switches the feature off never
    // pays for a table and a test that never enables it never touches disk.
    const dataDir = createStorageRoot(resolved).effectiveDataDir()
    const shortIds = resolved.shortIds.enabled
      ? new ShortIdStore({
        prefix: resolved.shortIds.prefix,
        digits: resolved.shortIds.digits,
        directory: dataDir,
      })
      : undefined
    const index = coldIndexSync(resolved, dataDir, coordinator, runtime, shortIds)
    if (index !== undefined) {
      // Registered before the tools so teardown cancels the timer first, and
      // after the runtime it reads so teardown runs the other way round.
      ctx.effect(() => () => { index.dispose() }, 'dsh-tingfeng: cold-library index timer')
      // Build once at startup. `notify` only ever came from a write, so a profile
      // that installed the feature onto a library it already had would keep
      // showing a column of blanks until someone happened to write something —
      // and on a fresh install that can be days. Building the index is the step
      // an install owes the reader, so it runs without waiting for a write.
      //
      // `flush` rather than `notify`: there is no burst of edits to coalesce at
      // startup, and a quiet period would just postpone the very first index a
      // new install is waiting to see. Not awaited — a slow summarising model
      // must not hold up the host coming up.
      void index.flush().catch((error: unknown) => {
        // A failed first build is not a reason to fail the start: the timer is
        // still armed by every later write, and the previous index stays valid.
        // It is, however, a reason to say so — an empty catch here made a first
        // build that never ran indistinguishable from one that ran and failed,
        // and that cost a restart to find out which.
        console.warn('dsh-tingfeng: the first cold-library index build failed', error)
      })
    }
    const onLibraryChange = index === undefined ? undefined : () => { index.notify() }
    writeHooks = { ...(shortIds === undefined ? {} : { shortIds }), ...(onLibraryChange === undefined ? {} : { onLibraryChange }) }
    const disposeTools = registerTools(ctx, runtime, coordinator, extensions, loader?.await?.(), shortIds, onLibraryChange, dataDir)
    return () => {
      writeHooks = {}
      disposeTools()
    }
  }, 'dsh-tingfeng: Source tool lifecycle')
  registerCommands(ctx.commands, runtime, coordinator, () => writeHooks)
  ctx.effect(() => {
    let wrapper: string | undefined
    const refresh = () => {
      try {
        const cfg = runtime.config
        const next = ensureCliFallbackScript({
          ...(cfg.cliPath === undefined ? {} : { cliPath: cfg.cliPath }),
          dataDir: createStorageRoot(cfg).effectiveDataDir(),
          cliFallback: cfg.cliFallback,
        })
        wrapper = next
      } catch (error) {
        wrapper = undefined
        console.warn('dsh-tingfeng: could not write cliFallback wrapper script', error)
      }
    }
    refresh()
    setCliFallbackHintProvider(() => wrapper)
    const unsubscribe = ctx.on('settings/document-updated', ((namespace: string) => {
      if (namespace === 'mnemon') refresh()
    }) as never)
    return () => {
      unsubscribe()
      setCliFallbackHintProvider(undefined)
    }
  }, 'dsh-tingfeng: cliFallback wrapper script')
  // Native DSH approval before any model-facing memory write tool runs; the
  // switch is read from the live runtime config, so it is opt-in and default off.
  ctx.effect(() => registerMemoryWriteApproval(ctx, runtime), 'dsh-tingfeng: memory write approval')
  registerGuidance(ctx, resolved, runtime)
  ctx.inject(['connection', 'webServer'], (webContext) => {
    // `inject` guarantees the service at runtime; retain the defensive guard
    // because HostContextShape also models profiles where it is absent.
    // Connection's RPC getter keeps its provider's injection scope. Carry
    // the explicitly injected server on our own Context so late registration
    // works without changing or restarting the shared Connection plugin.
    const connection = Context.is(webContext)
      ? webContext.extend({ webServer: webContext.get('webServer') }).connection
      : webContext.connection
    if (connection === undefined) return
    // The Starter updates through DSH's own plugin manager and profile, so a packaged
    // app's bundled pnpm serves it where no pnpm is on PATH.
    const versions = new VersionUpdateManager({
      mnemonCliPath: () => runtime.config.cliPath,
      bundleInstaller: () => ctx.get('pluginManager') as DshBundleInstaller | undefined,
      runningProfile: () => {
        const profile = ctx.get('profileContext') as { dir?: unknown; packageManager?: unknown } | undefined
        return typeof profile?.dir === 'string' ? { dir: profile.dir, packageManager: profile.packageManager !== undefined } : undefined
      },
      pluginCommand: () => dshPluginCommand(ctx.get('profileContext')),
    })
    // The skill library is an optional Tools component. Look it up at call
    // time so the cache holds one stable getter however the Loader ordered
    // its Entry against this Host.
    const skillLibrary = () => ctx.get('dshTingfengSkills') as import('./rpc.ts').SkillLibraryPort | undefined
    const rpc = registerRpc(connection, runtime, lifecycle, versions, () => hasNativeDirectoryPicker(ctx), skillLibrary)
    const settings = registerSettingsRpc(connection, hostSettings)
    const view = registerViewRpc(connection, runtime, extensions, memoryPlugins, lifecycle, pluginInstallation)
    if (Context.is(webContext)) {
      new MnemonRemoteService(webContext, {
        ...rpc,
        settings,
        view: view.read,
        viewWrite: view.write,
        management: resolved.remoteAccess === 'trusted-host',
      })
    }
  })
}

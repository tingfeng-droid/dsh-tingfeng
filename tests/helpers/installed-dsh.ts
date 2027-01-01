import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecutionInput, ToolExecutionResult } from '@deepseek-ai/dsh-tools'

/**
 * The DSH a real-host spec composes: the repository's pinned one, or the installation
 * DSH_HOST_ROOT names when `pnpm run test:installed-dsh` runs the root tests against it.
 */
export const requireDsh = createRequire(process.env.DSH_HOST_ROOT === undefined
  ? realpathSync(new URL('../../node_modules/@deepseek-ai/dsh/package.json', import.meta.url))
  : process.env.DSH_HOST_ROOT + '/package.json')

/** The version of the DSH the specs compose. */
export const dshVersion = (requireDsh('@deepseek-ai/dsh/package.json') as { version: string }).version

/**
 * Whether a DSH version is 0.2.1 or later, prereleases included. DSH 0.2.1 starts every child through
 * `startActivation`, has no `both` tools mode and refuses a filtered tool inside `run_code` before it
 * runs; DSH 0.2.0, the other supported host, does none of these.
 */
export function isDsh021(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/u).slice(0, 3).map(Number)
  return major > 0 || minor > 2 || (minor === 2 && patch >= 1)
}

/** Whether the DSH the specs compose is 0.2.1 or later. */
export const dsh021 = isDsh021(dshVersion)

/**
 * Whether a DSH version is 0.3.0 or later, prereleases included.
 *
 * DSH 0.3.0 changed two things a resume depends on: a resumed child is rebuilt from its durable
 * `subagent/descriptor` (so its recorded persona and tool filter come back, where 0.2.x rebuilt it
 * from the conversation), and `agent/created` no longer announces a resumed child, which the
 * subagent manager publishes as an Activation instead. Both differences are silent, so a spec that
 * asserts resume-time composition has to branch on this.
 */
export function isDsh030(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/u).slice(0, 3).map(Number)
  return major > 0 || minor > 3 || (minor === 3 && patch >= 0)
}

/** Whether the DSH the specs compose is 0.3.0 or later. */
export const dsh030 = isDsh030(dshVersion)

/**
 * Create a real DSH Agent through whichever creation surface the composed
 * host exposes.
 *
 * DSH 0.4.0-alpha.1..0.4.0-rc.1 exposed `ctx.agentLoop.create(id, options, meta)`
 * and returned the Agent; 0.4.0-rc.2 and 0.4.1-alpha.1 removed that wrapper.
 * `ctx.agents.create({ sessionId, agentOptions, meta })` exists on every
 * supported host and returns an `AgentHandle` ({ agent, dispose() }) — the
 * older `agentLoop.create` was literally this call unwrapped. Use this helper
 * from real-host specs so they compose whichever DSH they run against.
 */
export async function createAgent(ctx: Context, id: unknown, options: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) {
  const loop = (ctx as unknown as { agentLoop?: { create?: (id: unknown, options?: Record<string, unknown>, meta?: Record<string, unknown>) => Promise<unknown> } }).agentLoop
  if (typeof loop?.create === 'function') {
    return loop.create(id, options, meta) as Promise<{ id: string; [key: string]: unknown }>
  }
  const agents = (ctx as unknown as { agents: { create: (input: Record<string, unknown>) => Promise<{ agent: { id: string; [key: string]: unknown } }> } }).agents
  const handle = await agents.create({ sessionId: id, agentOptions: options, meta })
  return handle.agent
}

/**
 * Compose the published tool stack, including the separate executor plugins introduced in
 * DSH 0.2.2-alpha.2, and their 0.3.0 successors: the executor plugins became root tool
 * registries (`dsh-tool-registry-native` / `-ptc`) that `ctx.tools` routes to, and
 * `setExecutor()` became `setRoot()`. Return the scoped PTC selection used by
 * native/PTC real-host fixtures. This changes test composition only: shipped DSH
 * profiles own their executor selection.
 */
export async function loadTools(ctx: Context, mode: 'native' | 'both' = 'native', host: NodeJS.Require = requireDsh): Promise<(scope: Context) => Promise<void>> {
  const { default: ToolRuntime } = await import(host.resolve('@deepseek-ai/dsh-tools'))
  // `presentAs` exists only on the 0.2.1-and-earlier single-call host, so it is
  // read through a widening cast: the pinned 0.3.0 types never declare it.
  const legacy = ToolRuntime.prototype as unknown as { setExecutor?: unknown; setRoot?: unknown }
  if (typeof legacy.setRoot === 'function') {
    // DSH 0.3.0: registries are plugins that call `ctx.tools.setRoot()` themselves.
    // Both are named-export plugins (`apply`, `inject`, `name`) with no default.
    const [native, ptc] = await Promise.all([
      import(host.resolve('@deepseek-ai/dsh-tool-registry-native')),
      import(host.resolve('@deepseek-ai/dsh-tool-registry-ptc')),
    ])
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(native as never, {} as never)
    // `plugin()` returns the fiber, not a promise: awaiting the call itself does
    // nothing. The PTC registry injects `tools`, `systemPrompt` and `ptcRuntime`
    // and only selects its root once those resolve, so the fiber has to settle
    // before the caller uses the scope.
    return async scope => { await scope.plugin(ptc as never, {} as never).await() }
  }
  if (typeof legacy.setExecutor !== 'function') {
    await ctx.plugin(ToolRuntime, { mode })
    return async scope => { (scope.tools as unknown as { presentAs(mode: string): void }).presentAs('ptc') }
  }
  const [native, ptc] = await Promise.all([
    import(host.resolve('@deepseek-ai/dsh-tool-executor-native')),
    import(host.resolve('@deepseek-ai/dsh-tool-executor-ptc')),
  ])
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(native)
  return async scope => { await scope.plugin(ptc) }
}

/**
 * Execute a single fixture probe through the Host's real guarded execution pipeline.
 * DSH 0.2.2 and 0.3.0 take model-call batches (`setExecutor` then `setRoot` marks that
 * shape); DSH 0.2.1 and earlier take one parsed call.
 */
export async function executeTool(ctx: Context, input: ToolExecutionInput): Promise<ToolExecutionResult> {
  const tools = ctx.tools as unknown as {
    setExecutor?: unknown
    setRoot?: unknown
    execute(call: unknown): Promise<unknown>
  }
  if (typeof tools.setExecutor !== 'function' && typeof tools.setRoot !== 'function') {
    return tools.execute(input) as Promise<ToolExecutionResult>
  }
  // The executor-based Host accepts model-call batches, including for calls outside a turn.
  const batch = await tools.execute({
    calls: [{ type: 'tool-call', id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
    agent: input.agent,
    signal: input.signal,
  }) as { results: { callId: string; result: ToolExecutionResult }[] }
  const result = batch.results.find(result => result.callId === input.callId)
  if (!result) throw new Error(`DSH omitted the result of fixture call ${input.callId}`)
  return result.result
}

/**
 * DSH 0.2.1's subagent runtime needs the working directory service, which needs fs; DSH 0.2.0 has neither.
 * `host` resolves from the DSH being composed, the one the specs compose unless a spec names another. The
 * version decides, not whether the package resolves: under `pnpm run`, NODE_PATH reaches this repository's
 * own DSH packages from any installation.
 */
export async function loadWorkingDirectory(ctx: { get(name: string): unknown; plugin(plugin: never, config?: never): unknown }, host: NodeJS.Require = requireDsh): Promise<void> {
  if (!isDsh021((host('@deepseek-ai/dsh/package.json') as { version: string }).version)) return
  if (ctx.get('fs') === undefined) {
    const fs = await import(host.resolve('@deepseek-ai/dsh-fs-local')) as { default: unknown }
    await ctx.plugin(fs.default as never, { cwd: tmpdir() } as never)
  }
  const workingDirectory = await import(host.resolve('@deepseek-ai/dsh-working-directory')) as { default: unknown }
  await ctx.plugin(workingDirectory.default as never)
}

/**
 * One standalone Session over an in-memory log, for specs that need the host's
 * real surface and append semantics without a composition.
 *
 * DSH 0.3.0 removed `Session.create(id, seed, header)`: a Session is now built
 * from Session data, so this assembles `ArraySessionData` over a fresh header
 * and calls `Session.fromData(data, { mode: 'create' })`. Array data keeps the
 * whole log in memory and needs no `sessionData` service beyond the state reads
 * these specs never make.
 */
/** One standalone Session over an in-memory log, as these specs use it. */
export type StandaloneSession = Awaited<ReturnType<typeof standaloneSession>>

/**
 * One standalone Session over an in-memory log, for specs that need the host's
 * real surface and append semantics without a composition.
 *
 * DSH 0.3.0 removed `Session.create(id, seed, header)`: a Session is now built
 * from Session data, so this assembles `ArraySessionData` over a fresh header
 * and calls `Session.fromData(data, { mode: 'create' })`. Array data keeps the
 * whole log in memory and needs no `sessionData` service beyond the state reads
 * these specs never make.
 */
export async function standaloneSession(id: string, host: NodeJS.Require = requireDsh) {
  const { SessionId, buildSessionHeader, checkSessionLog } = await import(host.resolve('@deepseek-ai/dsh-session'))
  const { Session } = await import(host.resolve('@deepseek-ai/dsh-session-store'))
  const { ArraySessionData } = await import(host.resolve('@deepseek-ai/dsh-session-data'))
  const sessionId = SessionId(id)
  // Format v4 requires `delegationDepth` (and `isSeeded`) on every header, so the
  // builder is given the top-level values a task fixture records.
  const header = buildSessionHeader(sessionId, { createdAt: 0, delegationDepth: 0, isSeeded: false })
  const log = checkSessionLog(sessionId, header, undefined, undefined, 'detached')
  // The data binds the `sessionData` service that creates it; these specs never
  // read registered state, so an empty State Map stands in for a real provider.
  const service = { getState: () => undefined, getStates: () => ({ asOfSeq: -1, states: {}, meta: {} }) }
  const data = new ArraySessionData(log, service as never)
  return Session.fromData(data, { mode: 'create' })
}

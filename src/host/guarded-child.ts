import { AsyncLocalStorage } from 'node:async_hooks'
import type { HostAgent, HostSubagentRun, ToolExecution } from './dsh.ts'
import { isChildOf } from './dsh.ts'

export interface GuardedChildHost {
  agents?: { isOwnedBy?(id: string, parent: HostAgent): boolean; get?(id: string): HostAgent | undefined }
  on(name: string, listener: (...args: never[]) => unknown): unknown
}

const startingChild = new AsyncLocalStorage<symbol>()

export interface GuardedChildOptions {
  /** What the child does, as the errors name it. */
  purpose: string
  /** Each child the start publishes, once its guard holds. */
  published?: (agent: HostAgent) => void
  /**
   * Start the child unguarded when it cannot be guarded, rather than refuse: on a DSH without
   * Agent ownership or scoped tool guards, or from a provider that runs no local child. A local
   * child with a scoped tool guard that DSH published out of the guard's sight still fails.
   */
  optional?: boolean
}

export async function startGuardedChild(
  host: GuardedChildHost,
  parent: HostAgent,
  start: () => Promise<HostSubagentRun>,
  guard: (execution: ToolExecution) => string | undefined,
  options: GuardedChildOptions,
): Promise<HostSubagentRun> {
  const { purpose, published } = options
  const agents = host.agents
  // DSH 0.3.0 removed `isOwnedBy`, so ownership is proved from the child's
  // persisted `parentSession` lineage instead (see `isChildOf`). What a guard
  // still needs is a way to observe the child Agent at all: `get` on the
  // registry, or the 0.2.x ownership check that also identifies it.
  if (typeof agents?.isOwnedBy !== 'function' && typeof agents?.get !== 'function') {
    if (options.optional === true) return start()
    throw new Error(`Mnemon ${purpose} requires DSH Agent ownership and scoped tool guard support`)
  }
  const pending = Symbol(`Mnemon ${purpose} publication`)
  const guards = new Map<HostAgent, () => unknown>()
  let attachmentError: unknown
  let run: HostSubagentRun | undefined
  const listener = host.on('agent/created', (({ agent }: { agent: HostAgent }) => {
    if (startingChild.getStore() !== pending || !isChildOf(agents, agent.id, parent)) return
    try {
      const tools = agent.ctx?.tools
      if (typeof tools?.guard !== 'function') {
        if (options.optional === true) return
        throw new Error(`Mnemon ${purpose} requires DSH scoped tool guard support`)
      }
      const dispose = tools.guard(guard)
      if (typeof dispose !== 'function') throw new Error(`Mnemon ${purpose} tool guard did not return a disposer`)
      guards.set(agent, dispose as () => unknown)
      published?.(agent)
    } catch (error) {
      attachmentError = error
      // Synchronous publication failure lets the provider roll back the child.
      throw error
    }
  }) as never)
  if (typeof listener !== 'function') throw new Error(`Mnemon ${purpose} creation observer did not return a disposer`)
  let disposeObserver: (() => unknown) | undefined = listener as () => unknown
  const closeObserver = async () => {
    const dispose = disposeObserver
    disposeObserver = undefined
    await dispose?.()
  }
  const release = async () => {
    const disposers = [...guards.values()]
    guards.clear()
    const outcomes = await Promise.allSettled(disposers.map(async dispose => { await dispose() }))
    const failed = outcomes.filter(outcome => outcome.status === 'rejected')
    if (failed.length) throw new AggregateError(failed.map(outcome => outcome.reason), `Mnemon ${purpose} guard cleanup failed`)
  }
  try {
    run = await startingChild.run(pending, start)
    if (attachmentError !== undefined) throw attachmentError
    const runId = run.id
    // A DSH 0.2.1 activation names its child only by id; the guard attached at publication still holds it.
    const child = run.localAgent ?? [...guards.keys()].find(agent => agent.id === runId)
    if (child === undefined || !guards.has(child)) {
      // Only a child that cannot be guarded runs as before; a guardable one published out of sight fails closed.
      const local = run.localAgent ?? agents.get?.(runId)
      if (options.optional === true && guards.size === 0 && typeof local?.ctx?.tools?.guard !== 'function') {
        await closeObserver()
        return run
      }
      throw new Error(`Mnemon ${purpose} provider did not publish a local child with its scoped tool guard`)
    }
    // Close publication observation before transferring the owned child; a
    // disposer failure must take the same rollback path as a failed start.
    await closeObserver()
    const active = run
    return { id: active.id, localAgent: child, result: active.result, async dispose() {
      try { await active.dispose() } finally { await release() }
    } }
  } catch (error) {
    try { await closeObserver() } catch { /* Preserve the original start failure. */ }
    try { await run?.dispose() } catch { /* Guards remain until child cleanup settles. */ }
    try { await release() } catch { /* Every guard disposer was attempted. */ }
    throw error
  }
}

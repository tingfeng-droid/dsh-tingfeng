import type { Context, Fiber } from '@deepseek-ai/cordis'

/**
 * Mount a plugin through `ctx.plugin(...)` and get its Fiber back on any Cordis
 * generation this repository's supported hosts ship.
 *
 * DSH 0.4.0-alpha.1..0.4.1-alpha.1's Cordis (4.2.x and 4.3.0) returns a
 * thenable wrapper around the Fiber: `await ctx.plugin(...)` settles to the
 * Fiber itself. DSH 0.4.1-alpha.1's own lockfile resolves `@deepseek-ai/cordis`
 * `~4.3.1-alpha.1` to 4.3.1-alpha.2, whose Fiber.then now settles to
 * `settled.value` (the class plugin's instance) instead of `this` — so
 * `await ctx.plugin(...)` is `undefined` for an object plugin like these tests
 * use. The synchronous return value is still the Fiber in both, so settle the
 * returned value and fall back to it when the awaited result has no Fiber.
 */
/** Whether a value looks like a live Cordis Fiber of this generation. */
function looksLikeFiber(value: unknown): value is Fiber {
  return value !== undefined && value !== null && typeof value === 'object'
    && 'ctx' in value && 'dispose' in value
}

/**
 * Convenience overload for call sites that pass `ctx` plus plugin/config:
 * calls `ctx.plugin(plugin, config)` and returns the settled Fiber.
 */
export async function mountPlugin(ctx: Context, plugin: Parameters<Context['plugin']>[0], config?: unknown): Promise<Fiber> {
  const pending = (ctx as unknown as { plugin(plugin: unknown, config?: unknown): PromiseLike<Fiber> & Fiber }).plugin(plugin, config)
  const settled = (await (pending as PromiseLike<Fiber>)) as Fiber | undefined
  if (looksLikeFiber(settled)) return settled
  if (looksLikeFiber(pending)) return pending
  // Some Cordis generations settle the thenable to nothing and hand back no
  // synchronous Fiber either; the freshly created fiber is still the newest
  // entry of the plugin's runtime registry — recover it there.
  const registry = (ctx as unknown as { registry?: { values(): IterableIterator<{ fibers: IterableIterator<Fiber> }> } }).registry
  if (registry !== undefined) {
    const fibers = [...registry.values()].flatMap(runtime => [...runtime.fibers])
    const newest = fibers.at(-1)
    if (looksLikeFiber(newest)) return newest
  }
  throw new Error('mountPlugin: no Fiber returned or recoverable for the mounted plugin')
}

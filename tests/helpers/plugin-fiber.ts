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
export async function awaitPlugin<T = unknown>(mount: PromiseLike<Fiber> | Fiber, ...rest: unknown[]): Promise<Fiber> {
  void rest
  const pending = mount as unknown as PromiseLike<Fiber> & Fiber
  const settled = (await pending) as Fiber | undefined
  return (settled ?? pending) as Fiber
}

/**
 * Convenience overload for call sites that pass `ctx` plus plugin/config:
 * calls `ctx.plugin(plugin, config)` and returns the settled Fiber.
 */
export async function mountPlugin(ctx: Context, plugin: unknown, config?: unknown): Promise<Fiber> {
  const pending = (ctx as unknown as { plugin(plugin: unknown, config?: unknown): PromiseLike<Fiber> & Fiber }).plugin(plugin, config)
  return awaitPlugin(pending)
}

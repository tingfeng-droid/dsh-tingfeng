import type { Context, Fiber } from '@deepseek-ai/cordis'

/**
 * Convenience overload for call sites that pass `ctx` plus plugin/config:
 * calls `ctx.plugin(plugin, config)` and returns the settled Fiber.
 *
 * The result wraps the Fiber in a plain object: the Fiber itself is a thenable
 * on the 4.3.1-alpha.2 Cordis generation, and an async function returning a
 * thenable gets its return value recursively unwrapped by the Promise chain —
 * which settles to `undefined` for an object plugin there. Wrapping keeps the
 * Fiber intact for the caller to destructure.
 */
export async function mountPlugin(ctx: Context, plugin: Parameters<Context['plugin']>[0], config?: unknown): Promise<{ fiber: Fiber }> {
  const pending = (ctx as unknown as { plugin(plugin: unknown, config?: unknown): PromiseLike<Fiber> & Fiber }).plugin(plugin, config)
  // Settle the mount first: the 4.2.x/4.3.0 thenable settles to the inner
  // Fiber; the 4.3.1-alpha.2 thenable settles to undefined for an object plugin.
  const settled = (await (pending as PromiseLike<Fiber>)) as Fiber | undefined
  const fiber = (settled ?? pending) as Fiber
  // Return the Fiber wrapped in a plain object so the Promise chain cannot
  // unwrap the thenable Fiber underneath.
  return { fiber }
}

import { describe, expect, it, vi } from 'vitest'
import { MemoryProviderAdapterRegistry } from '../src/providers/registry.ts'
import { NORMALIZED_RELEVANCE_SCORE, type MemoryProviderAdapter } from '../src/providers/adapter.ts'

describe('Memory Spaces adapter inspection direction', () => {
  it('passes inspect mode through the adapter and keeps a plain search as a use', async () => {
    const search = vi.fn(async (_body: never, request: { query: string; inspect?: boolean }) => ({
      results: [{ id: 'retained', content: request.query }],
    }))
    const adapters = new MemoryProviderAdapterRegistry([{ id: 'mnemon-native' as string, create: () => ({ id: 'mnemon-native', scoreSemantics: NORMALIZED_RELEVANCE_SCORE, status: async () => ({ healthy: true }), search,
        graph: async () => ({ nodes: [], edges: [], generatedAt: new Date().toISOString() }), list: async () => [], remember: async () => ({ action: 'stored' }) }) as MemoryProviderAdapter,
    }])
    expect(adapters.ids()).toEqual(['mnemon-native'])
    const adapter = adapters.create({ memorySpaces: {} as never, memoryBodies: {} as never, config: { timeoutMs: 2_000 } }).get('mnemon-native')!
    const body = { id: 'default' } as never
    await adapter.search(body, { query: 'inspect this', inspect: true })
    await adapter.search(body, { query: 'count this use' })
    expect(search.mock.calls.map(([, request]) => request.inspect === true)).toEqual([true, false])
  })
})

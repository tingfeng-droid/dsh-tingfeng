import { describe, expect, it, vi } from 'vitest'
import { resolveMemorySpacesConfig } from "../src/config.ts"
import { MemoryProviderAdapterRegistry } from '../src/providers/registry.ts'
import { adapterRegistry } from './providers.ts'
import type { MemoryProviderAdapter } from '../src/providers/adapter.ts'

function adapter(id: MemoryProviderAdapter['id']): MemoryProviderAdapter {
  return {
    id,
    status: vi.fn(async () => ({ healthy: true })),
    search: vi.fn(async () => ({ results: [] })),
    graph: vi.fn(async () => ({ nodes: [], edges: [], generatedAt: '2026-08-19T00:00:00.000Z' })),
    list: vi.fn(async () => []),
    remember: vi.fn(async () => null),
  }
}

describe('MemoryProviderAdapterRegistry', () => {
  it('owns factory registration lifecycle and rejects duplicates', () => {
    const registry = new MemoryProviderAdapterRegistry()
    const factory = { id: 'mnemon-native' as const, scoreSemantics: { kind: 'provider-native' as const }, create: () => adapter('mnemon-native') }
    const dispose = registry.register(factory)
    expect(registry.ids()).toEqual(['mnemon-native'])
    expect(() => registry.register(factory)).toThrow('already registered')
    dispose()
    dispose()
    expect(registry.ids()).toEqual([])
  })

  it('contains the bundled Mnemon Native provider behind its factory (3.0: third-party adapters removed)', () => {
    expect(adapterRegistry().ids()).toEqual(['mnemon-native'])
  })

  it('rejects a factory that returns an adapter under another identity', () => {
    const registry = new MemoryProviderAdapterRegistry([{
      id: 'mnemon-native',
      create: () => adapter('openviking'),
    }])
    expect(() => registry.create({
      memoryBodies: {} as never,
      config: resolveMemorySpacesConfig({}),
    })).toThrow('returned openviking')
  })
})

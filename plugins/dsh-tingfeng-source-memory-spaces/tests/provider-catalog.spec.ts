import { describe, expect, it } from 'vitest'
import { catalog, descriptors } from './providers.ts'
const MEMORY_PROVIDER_CATALOG = descriptors
const MEMORY_PROVIDER_IDS = descriptors.map(provider => provider.id)
const memoryProviderDescriptor = catalog.descriptor.bind(catalog)
const normalizeProviderMemoryConnection = catalog.normalizeMemory.bind(catalog)
const normalizeProviderServiceConnection = catalog.normalizeService.bind(catalog)
const normalizeProviderConnection = catalog.normalize.bind(catalog)
const publicProviderConnection = catalog.public.bind(catalog)

// 3.0 ships Mnemon Native as the single Provider: the external Providers (OpenViking, Honcho,
// Mem0, Hindsight, Holographic, RetainDB, ByteRover, Supermemory) were removed from the product.
describe('memory provider catalog', () => {
  it('exposes only the bundled Mnemon Native provider', () => {
    expect(MEMORY_PROVIDER_IDS).toEqual(['mnemon-native'])
    expect(MEMORY_PROVIDER_CATALOG).toHaveLength(1)
    expect(MEMORY_PROVIDER_CATALOG.filter(provider => provider.origin === 'third-party')).toHaveLength(0)
    expect(MEMORY_PROVIDER_CATALOG.map(provider => [provider.id, provider.workspaceBinding])).toEqual([
      ['mnemon-native', 'automatic'],
    ])
    expect(memoryProviderDescriptor('mnemon-native').capabilities).toMatchObject({ search: true, entities: true })
    for (const removed of ['openviking', 'honcho', 'mem0', 'hindsight', 'holographic', 'retaindb', 'byterover', 'supermemory']) {
      expect(() => memoryProviderDescriptor(removed as never)).toThrow(/unsupported memory provider/u)
    }
  })
})

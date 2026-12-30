import { describe, expect, it } from 'vitest'
import type { MemoryAvailableSource } from 'dsh-tingfeng/extension-sdk'
import { DEFAULT_MEMORY_VIEW_BUDGET } from 'dsh-tingfeng/testing'
import { createThreeTierStrategy, DEFAULT_MAX_PROJECTION_CHARACTERS, memoryStrategyConfiguration } from '../src/index.ts'

function fact(role: string, key: string): MemoryAvailableSource {
  return {
    sourceInstanceKey: `source:${key}`, sourceTypeId: key, role,
    routes: [], actions: [],
    availability: 'ready', revision: 'r1', capabilities: ['project'], routeIds: [], actionIds: [],
  }
}

describe('P1-3 default-three-tier own maxProjectionCharacters config', () => {
  it('exposes one clear field with default 16384 and validates bounds', () => {
    expect(DEFAULT_MAX_PROJECTION_CHARACTERS).toBe(16_384)
    expect(memoryStrategyConfiguration.fields.map(field => field.key)).toEqual(['maxProjectionCharacters', 'runtimeInstructionsStyle'])
    expect(memoryStrategyConfiguration.fields[0]!).toMatchObject({ input: 'number', defaultValue: 16_384, minimum: 1_024, maximum: 10_000_000 })
    expect(memoryStrategyConfiguration.fields[1]!).toMatchObject({ input: 'text', defaultValue: 'concise' })
    expect(() => createThreeTierStrategy(100)).toThrow(/maxProjectionCharacters/)
    expect(() => createThreeTierStrategy(2.5)).toThrow(/maxProjectionCharacters/)
    expect(() => createThreeTierStrategy(undefined, 'verbose' as never)).toThrow(/runtimeInstructionsStyle/)
  })

  it('caps projection budget by the smaller of configured cap and Host budget', () => {
    const facts = [fact('working-context', 'runtime'), fact('narrative', 'documents'), fact('durable-evidence', 'spaces')]
    const sum = (spec: { sources: Array<{ projection?: { maxCharacters?: number } }> }) =>
      spec.sources.reduce((total, source) => total + (source.projection?.maxCharacters ?? 0), 0)
    for (const [cap, hostBudget, expectedMax] of [[2_000, 10_000, 2_000], [8_000, 3_000, 3_000]] as const) {
      const strategy = createThreeTierStrategy(cap)
      const spec = strategy.compose({ scope: { storage: 'custom' }, scenario: 'test', budget: { ...DEFAULT_MEMORY_VIEW_BUDGET, maxProjectionCharacters: hostBudget } }, facts)
      expect(sum(spec)).toBeLessThanOrEqual(expectedMax)
    }
    const fromConfig = createThreeTierStrategy(2_500)
    const spec = fromConfig.compose({ scope: { storage: 'custom' }, scenario: 'test', budget: { ...DEFAULT_MEMORY_VIEW_BUDGET, maxProjectionCharacters: 50_000 } }, facts)
    expect(sum(spec)).toBeLessThanOrEqual(2_500)
  })
})

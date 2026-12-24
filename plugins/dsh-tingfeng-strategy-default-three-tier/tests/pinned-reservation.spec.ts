import { describe, expect, it } from 'vitest'
import type { MemoryAvailableSource, MemoryViewRequest } from 'dsh-tingfeng/contracts'
import { DEFAULT_THREE_TIER_VIEW_STRATEGY } from '../src/strategy.ts'

const BUDGET = { maxProjectionCharacters: 800, maxRoutes: 4, maxActions: 4, maxEvidenceResults: 4, maxEvidenceCharacters: 400 }
const request: MemoryViewRequest = { scope: { storage: 'custom' }, scenario: 'test', budget: BUDGET }
const roles = ['working-context', 'narrative', 'durable-evidence'] as const

function facts(minimum: number | undefined, role: string = 'working-context'): MemoryAvailableSource[] {
  return roles.map((entry, index) => ({
    sourceInstanceKey: `source:${entry}`, sourceTypeId: entry === 'working-context' ? 'runtime' : entry, role: entry,
    availability: 'ready', revision: `r${index}`, capabilities: ['project'], routeIds: [], actionIds: [], routes: [], actions: [],
    ...(entry === 'working-context' && minimum !== undefined ? { hints: { minimumProjectionCharacters: minimum } } : {}),
  }))
}

function runtimeAllocation(sources: readonly MemoryAvailableSource[]): number {
  const spec = DEFAULT_THREE_TIER_VIEW_STRATEGY.compose(request, sources, [])
  return spec.sources?.find(source => source.sourceInstanceKey === 'source:working-context')?.projection?.maxCharacters ?? 0
}

describe('three-tier pinned-projection reservation (Pin)', () => {
  it('gives the runtime source an ordinary 90% share when nothing is pinned', () => {
    expect(runtimeAllocation(facts(undefined))).toBe(Math.floor(BUDGET.maxProjectionCharacters * 0.9))
    expect(runtimeAllocation(facts(0))).toBe(Math.floor(BUDGET.maxProjectionCharacters * 0.9))
  })

  it('raises the runtime allocation to cover a pinned block larger than its 90% share', () => {
    expect(runtimeAllocation(facts(760))).toBe(760)
    expect(runtimeAllocation(facts(800))).toBe(800)
  })

  it('fails visibly when the View budget cannot hold the pinned block (never truncates pins)', () => {
    expect(() => DEFAULT_THREE_TIER_VIEW_STRATEGY.compose(request, facts(801) as never, [])).toThrow(/Pinned Runtime entries need 801 projection characters/)
    expect(() => DEFAULT_THREE_TIER_VIEW_STRATEGY.compose(request, facts(800) as never, [])).not.toThrow()
  })
})

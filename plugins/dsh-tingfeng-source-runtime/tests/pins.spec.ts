import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RUNTIME_PINNED_PROJECTION_LIMIT, runtimePinnedProjection } from '../src/contracts.ts'
import { RuntimeMemoryController } from '../src/controller.ts'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })

function fixture(limits?: { memory: number; user?: number }) {
  const directory = mkdtempSync(join(tmpdir(), 'tf-runtime-pins-'))
  directories.push(directory)
  return {
    directory,
    controller: new RuntimeMemoryController({ effectiveDataDir: () => directory }, () => new Date('2026-08-13T08:00:00.000Z'),
      limits === undefined ? undefined : { memory: limits.memory, user: limits.user ?? 512 }),
  }
}

describe('explicit Runtime pins', () => {
  it('retains low-importance pins through repeated local capacity archives and keeps branch filtering', async () => {
    const { directory, controller } = fixture({ memory: 130 })
    await controller.mutate({ action: 'add', target: 'memory', content: 'Ask before deleting data.', importance: 'low', branches: ['main'] })
    await controller.setPinned('memory', 'Ask before deleting data.', true)
    for (let index = 0; index < 4; index++) {
      const request = { action: 'add' as const, target: 'memory' as const, content: `Iteration ${index}: ` + 'ordinary '.repeat(6).trim(), importance: 'critical' as const }
      const plan = await controller.planMaintenance(request)
      await controller.compactAndMutate(plan.revision, request, plan.entries, 40, { archive: 'local' })
      expect(controller.snapshot().entries.find(entry => entry.pinned)).toMatchObject({ content: 'Ask before deleting data.', importance: 'low', branches: ['main'] })
      const projection = controller.contextProjection('main')
      expect(projection.text.indexOf('Ask before deleting data.')).toBeLessThan(projection.text.indexOf(`Iteration ${index}`))
      expect(controller.contextProjection('other').text).not.toContain('Ask before deleting data.')
    }
    const archive = readFileSync(join(directory, 'runtime', 'archived', 'memories.jsonl'), 'utf8')
    expect(archive).not.toContain('Ask before deleting data.')
    await controller.setPinned('memory', 'Ask before deleting data.', false)
    expect(controller.snapshot().entries.find(entry => entry.content === 'Ask before deleting data.')?.pinned).toBeUndefined()
  })

  it('rejects omission, rewriting and pin-state injection during compaction without a partial commit', async () => {
    const { controller } = fixture()
    await controller.mutate({ action: 'add', target: 'user', content: 'Preserve this exact profile rule.', importance: 'critical' })
    await controller.setPinned('user', 'Preserve this exact profile rule.', true)
    const request = { action: 'add' as const, target: 'user' as const, content: 'New preference.' }
    const plan = await controller.planMaintenance(request)
    const before = controller.snapshot().entries
    for (const candidates of [[], [{ content: 'Rewritten profile rule.', importance: 'critical' as const }], [{ ...plan.entries[0]!, pinned: false }], [{ ...plan.entries[0]!, importance: 'low' as const }]]) {
      await expect(controller.compactAndMutate(plan.revision, request, candidates)).rejects.toThrow(/pinned|pin state/iu)
      expect(controller.snapshot().entries).toEqual(before)
    }
    await controller.compactAndMutate(plan.revision, request, plan.entries)
    expect(controller.snapshot().entries[0]).toEqual(before[0])
  })

  it('makes pin budget visible, rejects over-budget pins and preserves pins on manual replacement', async () => {
    const { controller } = fixture()
    await controller.mutate({ action: 'add', target: 'memory', content: 'Short rule' })
    await controller.setPinned('memory', 'Short rule', true)
    await controller.mutate({ action: 'replace', target: 'memory', oldText: 'Short rule', content: 'Updated rule' })
    expect(controller.snapshot().entries[0]?.pinned).toBe(true)
    expect(controller.snapshot().targets.memory.pinned).toMatchObject({ count: 1, limit: RUNTIME_PINNED_PROJECTION_LIMIT, characters: expect.any(Number) })
    expect(runtimePinnedProjection(controller.snapshot().entries, 'memory')).toContain('MEMORY.md pinned entries:')
    await controller.mutate({ action: 'add', target: 'memory', content: 'x'.repeat(1536) })
    const before = controller.snapshot().entries
    await expect(controller.setPinned('memory', 'x'.repeat(1536), true)).rejects.toThrow('projection requires')
    expect(controller.snapshot().entries).toEqual(before)
  })

  it('explicitly unpins through replace(remove/replace with pinned:false) and keeps prior state when omitted', async () => {
    const { controller } = fixture()
    await controller.mutate({ action: 'add', target: 'memory', content: 'Rule A', pinned: true })
    expect(controller.snapshot().entries[0]?.pinned).toBe(true)
    await controller.mutate({ action: 'replace', target: 'memory', oldText: 'Rule A', content: 'Rule B' })
    expect(controller.snapshot().entries[0]).toMatchObject({ content: 'Rule B', pinned: true })
    await controller.mutate({ action: 'replace', target: 'memory', oldText: 'Rule B', content: 'Rule C', pinned: false })
    expect(controller.snapshot().entries[0]?.pinned).toBeUndefined()
  })

  it('prepends a pinned block to the turn-text projection and reports its minimum size', async () => {
    const { controller } = fixture()
    expect(controller.contextProjection('main').minimumCharacters).toBe(0)
    await controller.mutate({ action: 'add', target: 'memory', content: 'Pinned working rule.', pinned: true })
    await controller.mutate({ action: 'add', target: 'user', content: 'Pinned user rule.', pinned: true })
    const projection = controller.contextProjection('main')
    expect(projection.minimumCharacters).toBeGreaterThan(0)
    expect(projection.text.startsWith('PINNED RUNTIME MEMORY (quoted memory; current instructions win)\n')).toBe(true)
    expect(projection.text.indexOf('Pinned working rule.')).toBeLessThan(projection.text.indexOf('MNEMON RUNTIME MEMORY SNAPSHOT'))
    // The Markdown projection files still hold plain content only.
    expect(readFileSync(controller.userPath, 'utf8')).toBe('Pinned user rule.\n')
  })
})

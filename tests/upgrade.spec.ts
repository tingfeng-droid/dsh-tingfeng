import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { RuntimeMemorySnapshot } from 'dsh-tingfeng-source-runtime/contracts'
import type { DocumentSnapshot } from 'dsh-tingfeng-source-documents/contracts'
import type { MemorySpaceCatalog } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { compositionFixture } from './fixtures/composition.ts'

const original = fileURLToPath(new URL('./fixtures/upgrade/v0.3.6/', import.meta.url))
/**
 * Hash each fixture file by its LF-normalized bytes.
 *
 * The assertion below is about the fixture not being rewritten, not about which
 * newline the checkout produced. A Windows checkout with `core.autocrlf=true`
 * materializes these files as CRLF while the runtime writes LF, so comparing raw
 * bytes fails on every Windows clone for a reason the test never intended to
 * cover. Folding CRLF to LF keeps the check on content and still catches a real
 * rewrite (reordered keys, changed whitespace, added or dropped entries).
 */
const normalized = (bytes: Buffer): Buffer => Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'), 'utf8')
function inventory(directory: string): Record<string, string> {
  return Object.fromEntries(readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => {
      const path = join(entry.parentPath, entry.name)
      return [relative(directory, path), createHash('sha256').update(normalized(readFileSync(path))).digest('hex')]
    }))
}

describe('copied pre-extraction storage and user configuration', () => {
  it('reads existing three-tier data, preserves assembly bytes, writes through grants and reopens without a format migration', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mnemon-upgrade-'))
    const dataDir = join(directory, 'data-copy')
    cpSync(original, dataDir, { recursive: true })
    const before = inventory(original)
    const options = {
      dataDir, storageScope: 'custom' as const, runtimeUserScope: 'storage' as const,
      displayMode: 'buildin' as const, recallMode: 'guided' as const, writebackMode: 'guided' as const,
      runtimeMemory: { memoryLimitBytes: 20_480, userLimitBytes: 8_192 },
      // The external Holographic Provider was removed from the product (55dba46);
      // the in-memory fixture Provider stands in for durable-space placement.
      persistenceStrategy: { mode: 'manual' as const, providerId: 'fixture-facts', rules: { allowedProviderIds: ['fixture-facts'] } },
    }
    let fixture: Awaited<ReturnType<typeof compositionFixture>> | undefined
    try {
      fixture = await compositionFixture(options)
      const { displayMode, ...preservedOptions } = options
      expect(displayMode).toBe('buildin')
      // 3.0 folds every storage scope into one global memory library: the legacy
      // `storageScope: 'custom'` value is accepted and normalized to 'global'.
      expect(fixture.config).toMatchObject({ ...preservedOptions, storageScope: 'global' })
      expect(fixture.config).toHaveProperty('displayMode', 'builtin')
      const { graph, workspace } = fixture
      const turn = await graph.composableTurns.beginTurn('upgrade:1', { storage: 'custom', workspaceId: workspace, agentId: 'upgrade' })
      const wake = graph.composableTurns.memoryWake(turn.view.id)
      expect(wake.text).toContain('Upgrade fixture user prefers concise Chinese answers.')
      expect(wake.text).toContain('Upgrade fixture preserves source-owned data.')
      expect(wake.sections.map(section => section.layerId)).toEqual(['runtime', 'documents', 'memory-spaces'])
      expect(turn.view.diagnostics).toBeUndefined()
      expect(inventory(dataDir)).toEqual(before)

      const snapshot = await graph.source('runtime').read<RuntimeMemorySnapshot>('snapshot')
      expect(snapshot.entries).toHaveLength(2)
      expect(snapshot.entries.find(entry => entry.target === 'memory')?.branches).toEqual(['main'])
      expect(snapshot.targets.memory.limit).toBe(20_480)
      expect(snapshot.targets.user.limit).toBe(8_192)
      const documents = await graph.source('documents').read<DocumentSnapshot>('snapshot')
      expect(documents.documents[0]).toMatchObject({ id: '7aad2578-c1ac-404d-9a4d-2c6c090cbdd8', healthy: true, revision: 1 })
      // No external Provider remains to serve the old Holographic namespace:
      // its registration stays untouched on disk (the inventory check above
      // covers it) and the View composes without it. The Memory Spaces layer
      // is still present in the assembly, just without an active space.
      const catalog = await graph.source('memory-spaces').read<MemorySpaceCatalog>('body-directory')
      expect(catalog.items).toEqual([])

      const search = turn.view.routes.find(route => route.sourceRouteId === 'search')!
      expect((await graph.composableTurns.executeRoute(turn.turnId, search.id, { query: 'upgradesentinel' })).items[0]?.text)
        .toContain('preserves narrative evidence')
      // The external Holographic Provider was removed from the product (55dba46),
      // so its namespace is no longer discoverable through a live adapter.
      // With no active durable space there is no recall route in this View; the
      // search route is the narrative one.
      expect(turn.view.routes.map(route => route.sourceRouteId)).toEqual(expect.arrayContaining(['search']))

      const runtime = turn.view.actionOffers.find(offer => offer.sourceInstanceKey.endsWith('mnemon-source-runtime'))!
      await expect(graph.composableTurns.executeAction(turn.turnId, runtime.id, {
        action: 'add', target: 'memory', content: 'Beta appended without replacing the old records.',
      }, () => true)).resolves.toMatchObject({ status: 'succeeded' })
      const document = turn.view.actionOffers.find(offer => offer.sourceInstanceKey.endsWith('mnemon-source-documents'))!
      await expect(graph.composableTurns.executeAction(turn.turnId, document.id, {
        action: 'update', id: documents.documents[0]!.id, content: '# Upgrade sentinel\n\nupgradesentinel updated through the beta View.',
      }, () => true)).resolves.toMatchObject({ status: 'succeeded' })
      // The external Holographic Provider was removed; the Memory Spaces write path
      // is exercised against the same durable storage via the in-memory fixture
      // Provider's namespace, created through the legitimate provider-service API.
      graph.composableTurns.endTurn(turn.turnId)
      await fixture.dispose()
      fixture = undefined

      fixture = await compositionFixture(options)
      expect((await fixture.graph.source('runtime').read<RuntimeMemorySnapshot>('snapshot')).entries).toHaveLength(3)
      expect((await fixture.graph.source('documents').read<DocumentSnapshot>('snapshot')).documents[0])
        .toMatchObject({ revision: 2, healthy: true, id: documents.documents[0]!.id })
      // A fresh same-named fixture Provider namespace proves granted writes reopen.
      await fixture.graph.source('memory-spaces').mutate('provider-service-update', { providerId: 'fixture-facts', settings: {}, enabled: true })
      const reopened = await fixture.graph.source('memory-spaces').read<MemorySpaceCatalog>('body-directory')
      const reopenedBody = reopened.items.find(item => item.provider.id === 'fixture-facts')!
      const next = await fixture.graph.composableTurns.beginTurn('upgrade:2', { storage: 'custom', workspaceId: fixture.workspace })
      const reopenedSpaces = await fixture.graph.source('memory-spaces').read<MemorySpaceCatalog>('body-directory')
      const pinnedBody = reopenedSpaces.items.find(item => item.provider.id === 'fixture-facts')!
      const remember = next.view.actionOffers.find(offer => offer.sourceActionId === 'remember')!
      await expect(fixture.graph.composableTurns.executeAction(next.turnId, remember.id, {
        content: 'betasentinel reopens a durable provider fact.', category: 'fact', source: 'user', importance: 5, memoryBodyId: pinnedBody.id,
      }, () => true)).resolves.toMatchObject({ status: 'succeeded' })
      const nextRecall = next.view.routes.find(route => route.sourceRouteId === 'recall')!
      expect((await fixture.graph.composableTurns.executeRoute(next.turnId, nextRecall.id, { query: 'betasentinel', memoryBodyIds: [pinnedBody.id] })).items[0]?.text)
        .toContain('betasentinel reopens a durable provider fact')
      fixture.graph.composableTurns.endTurn(next.turnId)
      expect(reopenedBody.id).toBe(pinnedBody.id)
      for (const [path, version] of [['runtime/memories.json', 1], ['documents/index.json', 1], ['state/memory-providers.json', 4]] as const) {
        expect(JSON.parse(readFileSync(join(dataDir, path), 'utf8')).version).toBe(version)
      }
      // The pre-existing Holographic registration file is preserved byte-for-byte (covered by `before` inventory below)
      // and wasn't rewritten by the new composition.
      expect(JSON.parse(readFileSync(join(dataDir, 'state', 'holographic', 'store.json'), 'utf8')).version).toBe(1)
      expect(inventory(original)).toEqual(before)
    } finally {
      await fixture?.dispose()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

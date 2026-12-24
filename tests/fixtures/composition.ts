import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as runtimePlugin from 'dsh-tingfeng-source-runtime'
import * as documentsPlugin from 'dsh-tingfeng-source-documents'
import * as spacesPlugin from 'dsh-tingfeng-source-memory-spaces'
import * as strategyPlugin from 'dsh-tingfeng-strategy-default-three-tier'
import native from 'dsh-tingfeng-provider-mnemon-native'
import {
  MEMORY_SPACE_PROVIDER_API_VERSION, NORMALIZED_RELEVANCE_SCORE,
  defineMemorySpaceProvider, type MemorySpaceProviderEntry,
} from 'dsh-tingfeng-source-memory-spaces/provider-sdk'
import { Context, type Plugin } from '@deepseek-ai/cordis'
import type { MemorySpaceCatalog } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { resolveConfig, type Config } from '../../src/host/config.ts'
import { createRuntimeGraph, LiveMnemonRuntime } from '../../src/host/runtime.ts'
import type { HostWorkspaceRegistry, HostAgentsService } from '../../src/host/dsh.ts'
import { provideMemoryRuntime } from '../../src/core/runtime.ts'

/**
 * A disposable in-memory Provider used only by tests. The production bundle
 * ships no third-party Provider: Mnemon Native needs the real CLI, which a
 * test run cannot reach through a fake path. This double owns one namespace
 * ("fixture") and implements the same Provider SPI as a real adapter, so the
 * Source, Core and Host paths exercised by tests stay real.
 */
export function fixtureProvider(): MemorySpaceProviderEntry {
  const rows: Array<{ id: string; content: string; category: string; importance: number; tags: string[]; entities: string[]; source: string; createdAt: string; updatedAt: string }> = []
  const module = defineMemorySpaceProvider<undefined>({
    id: 'fixture-facts',
    apply(ctx, host) {
      host.install(ctx, {
        manifest: {
          apiVersion: MEMORY_SPACE_PROVIDER_API_VERSION, kind: 'provider', typeId: 'fixture-facts',
          packageName: 'dsh-tingfeng-provider-fixture-facts', version: '0.0.0-test', label: 'Fixture facts',
          summary: 'In-memory Provider for tests; never shipped.', origin: 'third-party', locality: 'local',
          workspaceBinding: 'provider-global', fields: [], secrets: [], scoreSemantics: 'normalized-relevance',
          capabilities: { search: true, browse: true, graph: true, entities: true, related: true, remember: true, link: false, forget: true, writeMode: 'exact', deletionMode: 'hard' },
        },
        create: () => ({
          id: 'fixture-facts', scoreSemantics: NORMALIZED_RELEVANCE_SCORE,
          discover: async () => [{ externalId: 'fixture', name: 'Fixture facts', description: 'In-memory fixture namespace', connection: {} }],
          status: async () => ({ healthy: true }),
          list: async () => rows.map(row => ({ ...row, tags: [...row.tags], entities: [...row.entities] })),
          search: async (_body, request) => {
            const query = String(request.query ?? '').toLocaleLowerCase()
            return { results: rows.filter(row => query === '' || row.content.toLocaleLowerCase().includes(query) || query.split(/\s+/u).some(word => word !== '' && row.content.toLocaleLowerCase().includes(word))).map(row => ({ ...row, score: 1 })) }
          },
          graph: async () => ({ nodes: [], edges: [], generatedAt: new Date().toISOString() }),
          remember: async (_body, request) => {
            const stamp = new Date().toISOString()
            const row = { id: 'fixture-' + (rows.length + 1), content: request.content, category: request.category ?? 'fact', importance: request.importance ?? 3, tags: [...(request.tags ?? [])], entities: [...(request.entities ?? [])], source: request.source ?? 'external', createdAt: stamp, updatedAt: stamp }
            rows.push(row)
            // Same receipt shape a real exact-write Provider returns: a committed action with the stored id.
            return { action: 'stored', id: row.id }
          },
          related: async (_body, id, depth = 1) => rows.filter(row => row.id !== id).slice(0, depth).map(row => ({ ...row, depth: 1 })),
          get: async (_body, id) => rows.find(row => row.id === id),
          forget: async (_body, id) => { const index = rows.findIndex(row => row.id === id); if (index >= 0) rows.splice(index, 1); return { action: 'deleted', id } },
          link: async () => ({ action: 'linked' }),
        }),
      })
    },
  })
  return { instanceId: 'fixture-facts', module, config: undefined }
}

/** Compose real, public Cordis modules. No Source controller or Host business binding. */
export async function compositionFixture(options: Config = {}, host: {
  workspaceRegistry?: HostWorkspaceRegistry; agents?: Pick<HostAgentsService, 'get'>; providers?: MemorySpaceProviderEntry[]
  entryPrefix?: string; documentsLimitBytes?: number
  /**
   * Mount the in-memory fixture Provider (default true) so memorySpace() can
   * create a durable test namespace without a real Mnemon CLI. Tests that
   * assert the production Provider catalog (which ships no third-party
   * service) turn it off.
   */
  fixtureProvider?: boolean
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mnemon-composition-'))
  const workspace = join(root, 'workspace')
  mkdirSync(workspace)
  const dataDir = join(root, 'data')
  const config = resolveConfig({ storageScope: 'custom', runtimeUserScope: 'storage', dataDir, cliPath: '/fake/mnemon', ...options })
  // Host-internal tests own a Core engine; independent plugins use the public
  // MemoryCompositionRunner instead. Neither needs an SDK escape hatch.
  const context = new Context()
  const extensions = provideMemoryRuntime(context)
  const entries = new WeakMap<object, string>()
  context.provide('loader', { locate: (fiber: object) => entries.get(fiber) })
  async function mount<C>(plugin: Plugin.Object<C>, entry: { instanceId: string; config?: C }) {
    const bound: Plugin.Object<C | undefined> = { ...plugin, apply(ctx: Context, config: C | undefined) {
      entries.set(ctx.fiber, entry.instanceId)
      return plugin.apply(ctx, config as C)
    } }
    const fiber = context.plugin(bound, entry.config)
    try { await fiber.await() }
    catch (error) { await fiber.dispose(); throw error }
    return () => fiber.dispose()
  }
  const entryId = (id: string) => (host.entryPrefix ? host.entryPrefix + ':' : '') + id
  const releases = [
    await mount(runtimePlugin, { instanceId: entryId('mnemon-source-runtime') }),
    await mount(documentsPlugin, { instanceId: entryId('mnemon-source-documents'), ...(host.documentsLimitBytes === undefined ? {} : { config: { limitBytes: host.documentsLimitBytes } }) }),
    await mount({ inject: ['mnemonMemory'], async apply(ctx: Context) {
      await spacesPlugin.installMemorySpaces(ctx, [
        { instanceId: native.id, module: native, config: undefined },
        ...(host.fixtureProvider === false ? [] : [fixtureProvider()]),
        ...(host.providers ?? []),
      ])
    } }, { instanceId: entryId('mnemon-source-memory-spaces') }),
    await mount(strategyPlugin, { instanceId: entryId('mnemon-strategy-default-three-tier') }),
  ]
  const graph = createRuntimeGraph(config, workspace, extensions)
  const workspaceRegistry = host.workspaceRegistry ?? {
    list: () => [{ id: 'workspace', title: 'Fixture', path: workspace }],
    get: (id: string) => id === 'workspace' ? { id, title: 'Fixture', path: workspace } : undefined,
  }
  const live = new LiveMnemonRuntime(graph, workspaceRegistry, host.agents, extensions)
  async function memorySpace() {
    const source = graph.source('memory-spaces')
    await source.mutate('provider-service-update', { providerId: 'fixture-facts', settings: {}, enabled: true })
    const catalog = await source.read<MemorySpaceCatalog>('body-directory')
    const existing = catalog.items.find(body => body.provider.id === 'fixture-facts')
    if (existing !== undefined) return existing
    throw new Error('Fixture Provider did not discover its namespace')
  }
  async function dispose() {
    live.dispose()
    await context.fiber.dispose()
    rmSync(root, { recursive: true, force: true })
  }
  return { root, workspace, config, mount, extensions, graph, live, releases, memorySpace, dispose }
}

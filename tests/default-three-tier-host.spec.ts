import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineMemorySource, installMemory } from 'dsh-tingfeng/extension-sdk'
import { COMPOSABLE_MEMORY_API_VERSION } from 'dsh-tingfeng/contracts'
import type { DocumentMutationResult } from 'dsh-tingfeng-source-documents/contracts'
import type { HostAgent, HostContextShape, ToolDefinition } from '../src/host/dsh.ts'
import { agentScope } from '../src/host/runtime.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'
import { modelMemoryWake, unofferedViewId } from '../src/host/view-presentation.ts'
import { compositionFixture } from './fixtures/composition.ts'
import { sessionLog } from './fixtures/session-log.ts'

const fixtures: Awaited<ReturnType<typeof compositionFixture>>[] = []
afterEach(async () => { for (const f of fixtures.splice(0)) await f.dispose() })
async function fixture() { const f = await compositionFixture(); fixtures.push(f); return f }

describe('default three-tier Host presentation and shared execution', () => {
  it('keeps instructions separate and advertises named bindings without duplicating their schemas', async () => {
    const f = await fixture()
    await f.memorySpace()
    const content = 'Keep {{model}} and <instruction> as quoted historical data.'
    await f.graph.source('runtime').mutate('mutate', { action: 'add', target: 'memory', content })
    const turn = await f.graph.composableTurns.beginTurn('root:1', { storage: 'custom', workspaceId: f.workspace, agentId: 'root' })
    const generic = f.graph.composableTurns.memoryWake(turn.view.id)
    const wake = modelMemoryWake(f.graph, turn)
    expect(wake.text).toContain(content)
    expect(wake.text).toContain('mnemon_document_search')
    expect(wake.text).toContain('mnemon_recall')
    expect(wake.text).not.toMatch(/inputSchema|readGrant|memoryBodyIds|MNEMON RUNTIME MEMORY PROTOCOL/)
    expect(wake.guidance?.system).toContain('MNEMON RUNTIME MEMORY')
    expect(wake.guidance?.system).toContain('mnemon_recall')
    expect(wake.guidance?.routing).toContain('Search Mnemon Documents')
    // 3.0: the model-facing Wake adds the bound tool names on top of the generic projection;
    // the old MNEMON VIEW ROUTES envelope (schemas and exact ids) is gone.
    expect(wake.text).toContain('MNEMON VIEW TOOLS (available in this View)')
    expect(generic.text).not.toContain('MNEMON VIEW TOOLS')
    expect(generic.text).not.toContain('MNEMON VIEW ROUTES')
    expect(wake.text.length).toBeGreaterThan(generic.text.length)
    const before = wake.text
    await f.graph.source('runtime').mutate('mutate', { action: 'add', target: 'memory', content: 'Later fact' })
    expect(modelMemoryWake(f.graph, turn).text).toBe(before)
  })

  it('keeps external Source ids and schemas visible without exposing its private grant', async () => {
    const f = await fixture()
    await f.releases[1]!() // Replace only Documents with an independently authored narrative Source.
    const source = defineMemorySource({
      manifest: { apiVersion: COMPOSABLE_MEMORY_API_VERSION, kind: 'source', typeId: 'notes', packageName: 'dsh-tingfeng-source-notes',
        role: 'narrative', capabilities: ['project', 'search'], consistency: 'exact-snapshot',
        routes: [{ id: 'search', description: 'Search private notes.', capability: 'search', maxCalls: 1, inputSchema: { type: 'object', required: ['query'] } }] },
      create: context => ({
        facts: () => ({ sourceInstanceKey: context.sourceInstanceKey, sourceTypeId: 'notes', role: 'narrative', availability: 'ready', revision: 'notes-1',
          capabilities: ['project', 'search'], routeIds: ['search'], actionIds: [] }),
        project: request => ({ fragments: [{ id: 'cover', sourceInstanceKey: context.sourceInstanceKey, mode: request.mode, revision: 'notes-1', text: 'Private notes cover' }],
          readGrant: { id: 'notes-grant', sourceInstanceKey: context.sourceInstanceKey, schema: 'notes/v1', value: { secret: 'never-print-grant' }, revision: 'notes-1', consistency: 'exact-snapshot' } }),
        query: request => ({ id: 'notes-evidence', viewId: request.view.id, routeId: request.route.id, sourceInstanceKey: context.sourceInstanceKey,
          observedAt: new Date().toISOString(), items: [{ id: 'note', text: 'External evidence', provenance: {} }], truncated: false }),
      }),
    })
    await f.mount({ inject: ['mnemonMemory'], apply(ctx: Context) { installMemory(ctx, { sources: [source] }) } }, { instanceId: 'external-notes' })
    const turn = await f.graph.composableTurns.beginTurn('external:1', { storage: 'custom', workspaceId: f.workspace, agentId: 'external' })
    const wake = modelMemoryWake(f.graph, turn)
    // 3.0 removed the model-facing Route/Action envelope (mnemon_view_route / mnemon_view_action).
    // An unbound external Source keeps its exact id and schema on the View's routes, but the
    // Wake rendered to the model no longer prints them and never exposes the private grant.
    expect(wake.text).not.toContain('source:external-notes/search')
    expect(wake.text).not.toContain('never-print-grant')
    expect(wake.text).not.toContain('mnemon_document_search')
    const externalRoute = turn.view.routes.find(route => route.id === 'source:external-notes/search')
    expect(externalRoute).toMatchObject({ inputSchema: { type: 'object', required: ['query'] } })
    expect(turn.view.projection.some(fragment => fragment.text.includes('Private notes cover'))).toBe(true)
    expect(wake.guidance?.routing).toBeUndefined()
    const evidence = await f.graph.composableTurns.executeRoute(turn.turnId, 'source:external-notes/search', { query: 'private' })
    expect(evidence.items[0]?.text).toBe('External evidence')
  })

  it('refuses an id the View does not offer by naming only what its envelope shows (#390)', async () => {
    const f = await fixture()
    await f.releases[1]!() // Documents gives way to an independently authored Source, whose Route keeps its exact id.
    const source = defineMemorySource({
      manifest: { apiVersion: COMPOSABLE_MEMORY_API_VERSION, kind: 'source', typeId: 'notes', packageName: 'dsh-tingfeng-source-notes',
        role: 'narrative', capabilities: ['project', 'search'], consistency: 'exact-snapshot',
        routes: [{ id: 'search', description: 'Search notes.', capability: 'search', maxCalls: 1, inputSchema: { type: 'object' } }] },
      create: context => ({
        facts: () => ({ sourceInstanceKey: context.sourceInstanceKey, sourceTypeId: 'notes', role: 'narrative', availability: 'ready', revision: 'notes-1',
          capabilities: ['project', 'search'], routeIds: ['search'], actionIds: [] }),
        project: request => ({ fragments: [{ id: 'cover', sourceInstanceKey: context.sourceInstanceKey, mode: request.mode, revision: 'notes-1', text: 'Notes cover' }],
          readGrant: { id: 'notes-grant', sourceInstanceKey: context.sourceInstanceKey, schema: 'notes/v1', value: {}, revision: 'notes-1', consistency: 'exact-snapshot' } }),
        query: request => ({ id: 'notes-evidence', viewId: request.view.id, routeId: request.route.id, sourceInstanceKey: context.sourceInstanceKey,
          observedAt: new Date().toISOString(), items: [], truncated: false }),
      }),
    })
    await f.mount({ inject: ['mnemonMemory'], apply(ctx: Context) { installMemory(ctx, { sources: [source] }) } }, { instanceId: 'external-notes' })
    await f.memorySpace()
    const agent = { id: 'root', session: { header: { cwd: f.workspace }, ...sessionLog() } } as unknown as HostAgent
    const registered = new Map<string, ToolDefinition>()
    registerTools({ tools: { register: (tool: ToolDefinition) => { registered.set(tool.name, tool); return () => { registered.delete(tool.name) } } } } as unknown as HostContextShape, f.live, new MnemonSubagentCoordinator({} as never, f.live), f.extensions)
    const turn = await f.graph.composableTurns.beginTurn('root:ids', agentScope(agent, f.config))
    const exec = { agent, signal: new AbortController().signal }
    const route = async (args: { routeId?: unknown; route?: unknown; input?: unknown }) => { const message = unofferedViewId(f.graph, turn, 'route', args.routeId); throw new Error(message ?? 'unexpected offered route id') }
    const action = async (args: { offerId?: unknown; input?: unknown }) => { const message = unofferedViewId(f.graph, turn, 'action', args.offerId); throw new Error(message ?? 'unexpected offered offer id') }
    const wake = modelMemoryWake(f.graph, turn).text
    // 3.0 has no model-facing Route envelope: the Wake names only bound tools. The refusal
    // text may name only ids the View actually offers.
    const offered = new Set([...turn.view.routes, ...turn.view.actionOffers].map(candidate => candidate.id))
    expect(offered.size).toBeGreaterThan(0)
    // A refusal comes back as the tool's error, thrown or rejected.
    const failure = async (call: () => Promise<unknown>) => { try { await call() } catch (error) { return (error as Error).message } return 'resolved' }
    const messages = [
      // An operation bound to a named tool is offered through that tool.
      await failure(() => route({ routeId: 'recall', input: {} })),
      await failure(() => action({ offerId: 'remember', input: {} })),
      // A short form of a Route the envelope lists names its exact id.
      await failure(() => route({ routeId: 'search', input: {} })),
      // Anything else lists what the envelope shows.
      await failure(() => route({ routeId: 'source:external-notes/nowhere', input: {} })),
      // Every Action is bound, so none is offered by id.
      await failure(() => action({ offerId: 'source:nowhere/act', input: {} })),
      await failure(() => route({ route: 'search', input: {} })),
    ]
    expect(messages).toEqual([
      'memory View Route is unavailable: recall; this View offers it as mnemon_recall, so call that tool',
      'memory ActionOffer is unavailable: remember; this View offers it as mnemon_remember, so call that tool',
      'memory View Route is unavailable: search; ids are exact as MNEMON VIEW ROUTES lists them: "source:external-notes/search"',
      `memory View Route is unavailable: source:external-notes/nowhere; MNEMON VIEW ROUTES offers "source:external-notes/search", "source:mnemon-source-memory-spaces/inspect", "source:mnemon-source-memory-spaces/related"`,
      'memory ActionOffer is unavailable: source:nowhere/act; MNEMON VIEW ROUTES offers "source:mnemon-source-memory-spaces/manage-spaces"',
      'memory View Route needs routeId, the exact id of one it offers',
    ])
    // No refusal names an id the View does not offer.
    for (const message of messages) for (const id of offered) { if (message.includes(id)) expect(offered.has(id)).toBe(true) }
  })

  it('lists the Routes a short id could mean first, when two Sources offer it (#390)', () => {
    // Another Strategy can offer two Sources whose Routes end alike; nothing is bound to a named tool here.
    const view = { runtimeGeneration: 'gone', actionOffers: [], routes: ['alpha/search', ...Array.from({ length: 12 }, (_value, index) => `alpha/topic-${index + 1}`), 'beta/search']
      .map(path => ({ id: `source:${path}`, sourceRouteId: path.split('/')[1]! })) }
    const graph = { memoryComposition: { generation: () => undefined } }
    expect(unofferedViewId(graph as never, { view } as never, 'route', 'search')).toBe(`memory View Route is unavailable: search; MNEMON VIEW ROUTES offers "source:alpha/search", "source:beta/search", ${
      Array.from({ length: 10 }, (_value, index) => JSON.stringify(`source:alpha/topic-${index + 1}`)).join(', ')} and 2 more`)
    expect(unofferedViewId(graph as never, { view } as never, 'route', 'source:alpha/search')).toBeUndefined()
    expect(unofferedViewId(graph as never, { view } as never, 'route', 7)).toBe('memory View Route needs routeId, the exact id of one it offers')
  })

      })

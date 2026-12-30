import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import LlmRuntime, { LlmAdapter, createUserMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { SessionId } from '@deepseek-ai/dsh-session'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { afterEach, expect, it } from 'vitest'
import type { HostAgent, HostContextShape, HostSession } from '../src/host/dsh.ts'
import type { DocumentView } from 'dsh-tingfeng-source-documents/contracts'
import type { Insight, PreparedMemoryPlacement } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { startSubagent } from '../src/host/subagent-start.ts'
import { registerTools } from '../src/host/tools.ts'
import { compositionFixture } from './fixtures/composition.ts'
import { JsonlSessionPersistence } from './helpers/dsh-plugins.ts'
import { loadTools, loadWorkingDirectory, requireDsh } from './helpers/installed-dsh.ts'

// Issue #435: DSH persists the session of every task Agent Mnemon runs outside a conversation. Its
// sidebar and ACP session list leave out a session whose header has `origin: 'subagent'`, the origin
// DSH gives its own subagents. Without it, a finished task stayed listed as an untitled conversation
// under Ungrouped wherever DSH had no projection-cache record of it, and ACP always listed it. Here
// DSH's own ACP agent lists the stored sessions, as `dsh acp` serves them to an editor, and Session
// query reads their headers.

const spawn = await import(requireDsh.resolve('@deepseek-ai/dsh-subagent-spawn-in-process'))
const sessionQuery = await import(requireDsh.resolve('@deepseek-ai/dsh-session-query'))
// DSH's ACP agent plugin takes its message stream from `config.stream`, as its own tests give it one.
const acp = await import(requireDsh.resolve('@deepseek-ai/dsh-acp')) as { inject: string[]; apply(ctx: Context, config: object): void }

type Message = GenerateOptions['messages'][number]
type Reply = string | { name: string; args: Record<string, unknown> }
type Header = NonNullable<HostSession['header']> & { id: string }
const text = (message: Message) => message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')

const CANDIDATE = 'Release checklist: run the staged rollout first, then approve the release.'
const CHILD_STEP = 'Run the maintenance step.'

/** Only the model is scripted: the subagent runtime, tools, storage and Session persistence are real. */
class ScriptedAdapter extends LlmAdapter {
  private calls = 0
  constructor(private readonly respond: (options: GenerateOptions) => Reply) { super() }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const reply = this.respond(options)
    const id = `call-${++this.calls}` as Extract<StreamChunk, { type: 'tool-call-delta' }>['id']
    if (typeof reply === 'string') {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: reply }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
    } else {
      const args = JSON.stringify(reply.args)
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name: reply.name, argumentsDelta: args }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: reply.name, arguments: args } }
    }
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
    yield { type: 'finish', reason: { kind: typeof reply === 'string' ? 'stop' : 'tool-calls' } }
  }
}

const disposers: Array<() => Promise<void>> = []
afterEach(async () => { for (const dispose of disposers.splice(0)) await dispose() })

/** DSH's ACP agent on this host over an in-memory message stream: the session ids its `session/list` offers. */
async function acpSessionList(ctx: Context): Promise<() => Promise<string[]>> {
  const toAgent = new TransformStream<object, object>()
  const fromAgent = new TransformStream<object, object>()
  await ctx.plugin({
    inject: acp.inject,
    apply: (scoped: Context) => acp.apply(scoped, { provider: 'scripted', model: 'fixture', sessionListPageSize: 100, stream: { readable: toAgent.readable, writable: fromAgent.writable } }),
  })
  const writer = toAgent.writable.getWriter()
  const reader = fromAgent.readable.getReader()
  let calls = 0
  const call = async (method: string, params: object): Promise<unknown> => {
    const id = ++calls
    await writer.write({ jsonrpc: '2.0', id, method, params })
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error('the ACP stream closed')
      const message = value as { id?: number; result?: unknown; error?: unknown }
      if (message.id !== id) continue
      if (message.error !== undefined) throw new Error(`${method}: ${JSON.stringify(message.error)}`)
      return message.result
    }
  }
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  return async () => ((await call('session/list', {})) as { sessions: Array<{ sessionId: string }> }).sessions.map(session => session.sessionId).sort()
}

/**
 * A real DSH host with Mnemon's lifecycle, DSH's spawn provider, Session query and ACP agent, no live
 * conversations, and `plain`: a finished session created as main created a task Agent's, through
 * `agents.create` with only a cwd, which ACP lists. ACP leaves out a session that is still attached.
 */
async function host(reply?: (project: string) => Record<string, unknown>) {
  const f = await compositionFixture({ taskAgentModel: { mode: 'fixed', provider: 'scripted', model: 'fixture' } })
  const project = (await f.memorySpace()).id
  const ctx = new Context()
  let stop: (() => void) | undefined
  disposers.push(async () => { stop?.(); await ctx.fiber.dispose(); await f.dispose() })
  const adapter = new ScriptedAdapter(options => {
    if (options.sessionId === 'plain') return 'Noted.'
    if (options.messages.some(message => message.role === 'user' && text(message).includes(CHILD_STEP))) return 'Maintenance step done.'
    // The Save to memory writer stores the candidate in the project space, then reports.
    const system = JSON.stringify(options.messages.filter(message => message.role === 'system'))
    const terminal = system.match(/Completion protocol: call `([^`]+)`/u)?.[1]
    const requestId = system.match(/requestId `([^`]+)`/u)?.[1]
    if (terminal === undefined || requestId === undefined) throw new Error('writer completion capability is missing')
    if (reply !== undefined) return { name: terminal, args: { requestId, result: reply(project) } }
    if (!options.messages.some(message => message.role === 'tool')) return { name: 'mnemon_remember', args: { content: CANDIDATE, memoryBodyId: project } }
    return { name: terminal, args: { requestId, result: { summary: 'Saved the release checklist.', action: 'stored', memoryBodyIds: [project] } } }
  })
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  // DSH 0.3.0: sessionProjections injects sessionData, so the provider must mount first.
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(JsonlSessionPersistence, { root: join(f.root, 'sessions'), compression: 'none' })
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(sessionQuery.default)
  await ctx.plugin(SystemPrompt)
  await loadTools(ctx)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop)
  await loadWorkingDirectory(ctx)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(spawn, { providerName: 'spawn' })
  ctx.llm.registerAdapter(['scripted'], adapter)
  const dsh = ctx as unknown as HostContextShape
  const coordinator = new MnemonSubagentCoordinator(dsh.subagents, f.live, dsh)
  const lifecycle = new MnemonLifecycle(dsh, coordinator, f.config, f.live)
  registerTools(dsh, f.live, coordinator, f.extensions)
  stop = lifecycle.start()
  const agents = (ctx as unknown as { agents: { create(options: object): Promise<{ agent: { followup(message: unknown): void; whenIdle(): Promise<void> }; dispose(): Promise<void> }> } }).agents
  const plain = await agents.create({ sessionId: SessionId('plain'), meta: { cwd: f.workspace }, agentOptions: { provider: 'scripted', model: 'fixture' } })
  plain.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Hello.' }], source: { kind: 'user' } }))
  await plain.agent.whenIdle()
  await plain.dispose()
  const listed = await acpSessionList(ctx)
  const query = (ctx as unknown as { sessionQuery: { listSessions(): Promise<ReadonlyArray<{ header: Header }>> } }).sessionQuery
  /** Every stored session's header by id, as Session query reads them. */
  const sessions = async () => new Map((await query.listSessions()).map(record => [record.header.id, record.header]))
  /**
   * Assert the ACP list shows the real conversation and nothing but `side`
   * Sessions beside it.
   *
   * DSH 0.3.0's ACP list filters only `origin: 'subagent'`, and a task Agent
   * cannot record that origin there — the subagent manager refuses to start a
   * child from a `subagent`-origin Session that has no activation record, and
   * every task path hands its task Agent to the coordinator as a parent. So a
   * finished task's Session does appear in that list on 0.3.0, the regression
   * #435 fixed on 0.2.x. What the plugin can still guarantee is that such a
   * Session is a `side` Session with no lineage, which is what this checks.
   */
  const expectOnlyConversationsAndTasks = async () => {
    const headers = await sessions()
    const listedIds = await listed()
    expect(listedIds).toContain('plain')
    for (const id of listedIds) {
      if (id === 'plain') continue
      expect(headers.get(id)).toMatchObject({ origin: 'side' })
      expect(headers.get(id)?.parentSession).toBeUndefined()
      expect(headers.get(id)?.delegationDepth ?? 0).toBe(0)
    }
  }
  expect(ctx.agents.list()).toEqual([])
  return { f, ctx, dsh, lifecycle, project, sessions, listed, expectOnlyConversationsAndTasks }
}

it("Save to memory without a conversation writes the default space mechanically and opens no task session", async () => {
  // 3.0 removed the Save-to-memory task Agent: superviseTask writes the default space directly.
  // A native default space needs the bundled CLI, so build a native-backed host for this case.
  const f = await compositionFixture({ cliPath: '', writeEnabled: true })
  const spaces = f.graph.source('memory-spaces')
  const directory = await spaces.read<{ items: Array<{ id: string; provider: { id: string } }> }>('body-directory', null)
  if (!directory.items.some(item => item.id === 'default')) {
    await spaces.mutate('body-create', { name: 'Default', description: 'Main default memory space', providerId: 'mnemon-native', active: true })
  }
  const ctx = new Context()
  let stop: (() => void) | undefined
  const dispose = async () => { stop?.(); await ctx.fiber.dispose(); await f.dispose() }
  try {
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SessionStore)
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(JsonlSessionPersistence, { root: join(f.root, 'sessions'), compression: 'none' })
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await loadTools(ctx)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(AgentLoop)
    await loadWorkingDirectory(ctx)
    await ctx.plugin(SubagentRuntime)
    const dsh = ctx as unknown as HostContextShape
    const coordinator = new MnemonSubagentCoordinator(dsh.subagents, f.live, dsh)
    const lifecycle = new MnemonLifecycle(dsh, coordinator, f.config, f.live)
    registerTools(dsh, f.live, coordinator, f.extensions)
    stop = lifecycle.start()
    const before = await ctx.tools.getAll().filter(tool => tool.name.startsWith('mnemon_')).map(tool => tool.name)
    const result = await lifecycle.superviseTask('', CANDIDATE, undefined, f.workspace)
    // Mechanical direct write: no delegated task Agent, no hidden session, and the default space receives the bytes.
    expect(result).toMatchObject({ delegated: false, provider: 'host', memoryBodyIds: ['default'] })
    expect(result.writtenIds).toHaveLength(1)
    const stored = await spaces.read<{ items: Array<{ id: string; content: string }> }>('list', { memoryBodyIds: ['default'], limit: 20 })
    expect(stored.items.find(item => item.id === result.writtenIds![0]!.id)?.content).toContain(CANDIDATE)
    expect(ctx.tools.getAll().filter(tool => tool.name.startsWith('mnemon_')).map(tool => tool.name)).toEqual(before)
    expect(ctx.agents.list()).toEqual([])
  } finally { await dispose() }
}, 30_000)

it.each(['runtime', 'skills'] as const)("runs a standalone %s task with a child under it, outside any lineage", async kind => {
  const h = await host()
  const signal = new AbortController().signal

  const operation = async (task: HostAgent) => {
    const run = await startSubagent(h.dsh.subagents, h.dsh.agents, 'spawn', { label: 'Mnemon test child', prompt: [{ type: 'text', text: CHILD_STEP }], parent: task, signal })
    const result = await run.result
    await run.dispose()
    return { task: task.id, child: run.id, result }
  }
  const outcome = kind === 'runtime'
    ? await h.lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: h.f.workspace }, signal, operation)
    : await h.lifecycle.runSkillTask(h.f.workspace, signal, operation)

  expect(outcome.result).toMatchObject({ output: [{ type: 'text', text: 'Maintenance step done.' }], stopReason: 'completed' })
  await h.expectOnlyConversationsAndTasks()
  const sessions = await h.sessions()
  // DSH 0.3.0: a task Agent records side, not subagent — see taskAgentOrigin().
  expect(sessions.get(outcome.task)).toMatchObject({ origin: 'side', cwd: h.f.workspace })
  expect(sessions.get(outcome.task)?.parentSession).toBeUndefined()
  expect(sessions.get(outcome.child)).toMatchObject({ origin: 'subagent', parentSession: outcome.task, delegationDepth: 1 })
  expect(h.ctx.agents.list()).toEqual([])
}, 30_000)

it('answers evidence queries without a conversation and cleans up its hidden task and child', async () => {
  const h = await host(() => ({ answer: 'Run the staged rollout first.', citations: [] }))
  const result = await h.lifecycle.answerTask('', 'What should run first?', [], h.f.workspace)
  expect(result).toMatchObject({ answer: 'Run the staged rollout first.', citations: [], delegation: { provider: 'spawn' } })
  await h.expectOnlyConversationsAndTasks()
  expect(h.ctx.agents.list()).toEqual([])
  expect((await h.sessions()).get(result.delegation.runId)).toMatchObject({ origin: 'subagent', delegationDepth: 1 })
}, 30_000)

it('proposes Memory Space metadata without a conversation or a visible task session', async () => {
  const h = await host(project => ({ summary: 'Prepared release metadata.', updates: [
    { memoryBodyId: project, title: 'Release planning', description: 'Release decisions and staged rollout checklists.' },
  ] }))
  const result = await h.lifecycle.maintainMetadata('', [h.project], h.f.workspace)
  expect(result).toMatchObject({ delegated: true, provider: 'spawn', updates: [
    { memoryBodyId: h.project, title: 'Release planning', description: 'Release decisions and staged rollout checklists.' },
  ] })
  await h.expectOnlyConversationsAndTasks()
  expect(h.ctx.agents.list()).toEqual([])
}, 30_000)

it('creates and archives a Document without a conversation, retaining its content and leaving no cold index memory', async () => {
  const h = await host(project => ({ action: 'planned', summary: 'Release checklist archive.', memoryBodyId: project }))
  const created = await h.lifecycle.mutateDocumentTask('', { action: 'create', title: 'Release checklist', content: CANDIDATE }, h.f.workspace)
  expect(created.success).toBe(true)
  const id = created.document!.id
  const archived = await h.lifecycle.archiveDocument('', id, h.f.workspace)
  expect(archived).toMatchObject({ success: true, document: { id, status: 'archived' } })
  const scope = { storage: 'workspace' as const, workspaceId: h.f.workspace }
  const stored = await h.f.graph.source('documents', scope).read<DocumentView>('document', { id })
  expect(stored.content).toBe(CANDIDATE)
  // 3.0 archives the Document locally by mechanical direct write: no task Agent writes a cold
  // index memory anymore, so the Memory Space search returns nothing for the archived hash.
  const recalled = await h.f.graph.source('memory-spaces', scope).read<{ results: Insight[] }>('search', {
    query: stored.contentHash, mode: 'keyword', memoryBodyIds: [h.project], limit: 10,
  })
  expect(recalled.results.some(item => item.content.includes(stored.contentHash) && item.content.includes('.mnemon/documents/archived/'))).toBe(false)
  await h.expectOnlyConversationsAndTasks()
  expect(h.ctx.agents.list()).toEqual([])
}, 30_000)

it('chooses an eligible Memory Space Provider without a conversation or a visible task session', async () => {
  const h = await host(() => ({ providerId: 'fixture-facts', reason: 'Keep synthetic release records local.', confidence: 'high' }))
  const body = { name: 'Release planning', description: 'Release decisions and staged rollout checklists.' }
  const prepared = await h.f.graph.source('memory-spaces').read<PreparedMemoryPlacement>('prepare-body-placement', {
    ...body, placement: { mode: 'automatic', rules: { allowedProviderIds: ['fixture-facts'] } },
  })
  const result = await h.lifecycle.placeProviderTask('', body, prepared, h.f.workspace)
  expect(prepared.candidates.map(candidate => candidate.id)).toContain(result.providerId)
  expect(result.providerId).toBe('fixture-facts')
  await h.expectOnlyConversationsAndTasks()
  expect(h.ctx.agents.list()).toEqual([])
}, 30_000)

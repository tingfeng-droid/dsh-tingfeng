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
import { expect, it } from 'vitest'
import native from 'dsh-tingfeng-provider-mnemon-native'
import * as spaces from 'dsh-tingfeng-source-memory-spaces'
import * as scoped from './fixtures/scoped-extension.ts'
import * as general from './fixtures/general-strategy.ts'
import type { DocumentSnapshot } from 'dsh-tingfeng-source-documents/contracts'
import type { HostAgent, HostContextShape } from '../src/host/dsh.ts'
import { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'
import { compositionFixture } from './fixtures/composition.ts'
import { JsonlSessionPersistence } from './helpers/dsh-plugins.ts'
import { createAgent, loadTools, loadWorkingDirectory, requireDsh } from './helpers/installed-dsh.ts'

const spawn = await import(requireDsh.resolve('@deepseek-ai/dsh-subagent-spawn-in-process'))
const fork = await import(requireDsh.resolve('@deepseek-ai/dsh-subagent-fork-in-process'))
type Reply = string | { name: string; args: Record<string, unknown> }
type Respond = (options: GenerateOptions) => Reply | Promise<Reply>
class ScriptedAdapter extends LlmAdapter {
  private calls = 0
  constructor(private readonly respond: Respond) { super() }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const reply = await this.respond(options)
    const id = `lifecycle-${++this.calls}` as Extract<StreamChunk, { type: 'tool-call-delta' }>['id']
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

async function harness(respond: Respond, configure?: (f: Awaited<ReturnType<typeof compositionFixture>>) => Promise<void>) {
  const f = await compositionFixture()
  const ctx = new Context()
  let stop: (() => void) | undefined
  let stopTools: (() => void) | undefined
  let coordinator: MnemonSubagentCoordinator | undefined
  const dispose = async () => { stop?.(); stopTools?.(); coordinator?.dispose(); await ctx.fiber.dispose(); await f.dispose() }
  try {
    await configure?.(f)
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SessionStore)
    // DSH 0.3.0: sessionProjections injects sessionData, so the provider must mount first.
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(JsonlSessionPersistence, { root: join(f.root, 'sessions'), compression: 'none' })
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await loadTools(ctx)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(AgentLoop)
    await loadWorkingDirectory(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(spawn, { providerName: 'spawn' })
    await ctx.plugin(fork, { providerName: 'fork' })
    ctx.llm.registerAdapter(['mock'], new ScriptedAdapter(respond))
    const host = ctx as unknown as HostContextShape
    coordinator = new MnemonSubagentCoordinator(host.subagents, f.live, host)
    stopTools = registerTools(host, f.live, coordinator, f.extensions)
    stop = new MnemonLifecycle(host, coordinator, f.config, f.live).start()
    const parent = await createAgent(ctx, SessionId('parent'), { provider: 'mock', model: 'mock' }, { cwd: f.workspace })
    const turn = async (text: string) => {
      parent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
      await parent.whenIdle()
    }
    return { ...f, ctx, coordinator, parent: parent as unknown as HostAgent, session: parent.session, turn, dispose }
  } catch (error) { await dispose(); throw error }
}

it('creates and immediately updates a Document through real Host tools in one General-strategy turn (#559)', async () => {
  let calls = 0
  let id = ''
  const f = await harness(async options => {
    if (calls++ === 0) return { name: 'mnemon_document_manage', args: { action: 'create', title: 'Same-turn correction', content: 'Synthetic first draft.' } }
    if (calls === 2) {
      const snapshot = await f.graph.source('documents').read<DocumentSnapshot>('snapshot')
      id = snapshot.documents.find(document => document.title === 'Same-turn correction')!.id
      expect(JSON.stringify(options.messages)).toContain(id)
      return { name: 'mnemon_document_manage', args: { action: 'update', id, content: 'Synthetic corrected draft.' } }
    }
    return 'Corrected.'
  }, async f => {
    f.config.memoryTopology.strategyId = 'general'
    await f.mount(general, { instanceId: 'general' })
  })
  try {
    await f.turn('Create the synthetic draft, then correct it immediately.')
    expect(calls).toBe(3)
    expect(await f.graph.source('documents').read('document', { id })).toMatchObject({ content: 'Synthetic corrected draft.', revision: 2 })
    const receipts = f.parent.session.snapshotEvents().filter(event => event.type === 'tool/result')
    expect(receipts).toHaveLength(2)
    expect(JSON.stringify(receipts)).not.toContain('"isError":true')
  } finally { await f.dispose() }
}, 20_000)

it('updates an already loaded Agent schema and keeps Documents/Runtime usable with Memory Spaces absent', async () => {
  const requests: string[][] = []
  let calls = 0
  const f = await harness(options => {
    requests.push((options.tools ?? []).map(tool => tool.name))
    if (calls++ === 0) return { name: 'mnemon_runtime_memory', args: { action: 'add', target: 'memory', content: 'Synthetic retained runtime fact.' } }
    if (calls === 2) return { name: 'mnemon_document_manage', args: { action: 'create', title: 'Synthetic record', content: 'Synthetic project record with no Memory Spaces.' } }
    return 'Done.'
  }, async f => { await f.releases[2]!() })
  try {
    await f.turn('Record the synthetic runtime fact and Document.')
    // 3.0: the four tools still registered without Memory Spaces are Document manage/search,\n    // Runtime memory and the internal subagent receipt tool.\n    expect(requests[0]).toEqual(expect.arrayContaining(['mnemon_document_manage', 'mnemon_document_search', 'mnemon_runtime_memory', 'mnemon_subagent_result']))\n    expect(requests[0]).not.toContain('mnemon_recall')
    expect(await f.graph.source('runtime').read('snapshot')).toMatchObject({ entries: [expect.objectContaining({ content: 'Synthetic retained runtime fact.' })] })
    expect(await f.graph.source('documents').read('snapshot')).toMatchObject({ activeCount: 1 })
    const receipts = f.parent.session.snapshotEvents().filter(event => event.type === 'tool/result')
    expect(receipts).toHaveLength(2)
    expect(JSON.stringify(receipts)).not.toContain('"isError":true')
    const release = await f.mount({ inject: ['mnemonMemory'], async apply(ctx: Context) {
      await spaces.installMemorySpaces(ctx, [{ instanceId: native.id, module: native, config: undefined }])
    } }, { instanceId: 'mnemon-source-memory-spaces' })
    await f.turn('Inspect the next model schema.')
    expect(requests.at(-1)).toEqual(expect.arrayContaining(['mnemon_document_manage', 'mnemon_document_search', 'mnemon_forget', 'mnemon_link', 'mnemon_recall', 'mnemon_remember', 'mnemon_runtime_memory', 'mnemon_subagent_result']))
    expect(requests.at(-1)).toContain('mnemon_recall')
    await release()
    await f.turn('Inspect the schema after disabling the Source again.')
    expect(requests.at(-1)).toHaveLength(4)
    expect(requests.at(-1)).not.toContain('mnemon_recall')
  } finally { await f.dispose() }
}, 20_000)

it.each(['add', 'replace'] as const)('persists well-formed Runtime %s metadata and continues the same conversation (#548)', async action => {
  const content = 'x'.repeat(158) + '\u{1F600}' + ' retained memory'
  const requests: GenerateOptions[] = []
  const f = await harness(options => {
    requests.push(options)
    if (requests.length === 1) return { name: 'mnemon_runtime_memory', args: {
      action, target: 'memory', content, ...(action === 'replace' ? { old_text: 'Synthetic original.' } : {}),
    } }
    return 'The synthetic memory is retained.'
  }, async f => {
    if (action === 'replace') await f.graph.source('runtime').mutate('mutate', { action: 'add', target: 'memory', content: 'Synthetic original.' })
  })
  const reader = new Context()
  try {
    await f.turn('Save this synthetic memory.')
    await f.turn('Continue this same conversation.')
    expect(requests).toHaveLength(3)
    expect(await f.graph.source('runtime').read('snapshot')).toMatchObject({ entries: [expect.objectContaining({ content })] })
    const events = f.parent.session.snapshotEvents()
    const results = events.filter(event => event.type === 'tool/result')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ data: { meta: { committed: true, item: { title: 'x'.repeat(158) + '…', excerpt: content } } } })

    // JSON.stringify escapes lone surrogates instead of rejecting them. Validate
    // decoded strings too: strict request decoders reject those escaped values.
    const assertStrings = (value: unknown): void => {
      if (typeof value === 'string') expect(value.isWellFormed()).toBe(true)
      else if (value !== null && typeof value === 'object') Object.values(value).forEach(assertStrings)
    }
    requests.forEach(request => assertStrings(request.messages))
    await reader.plugin(JsonlSessionPersistence, { root: join(f.root, 'unicode-reload'), compression: 'none' })
    const session = f.session
    const writer = await reader.sessionPersistence.create({ ...session.header, delegationDepth: session.header.delegationDepth ?? 0 })
    try { await writer.append(session.snapshotEvents()); await writer.flush() } finally { await writer.close() }
    const handle = await reader.sessionPersistence.open(session.id, 'read')
    try {
      const restored = await handle.read()
      expect(restored.events).toEqual(events)
      assertStrings(restored.events)
    } finally { await handle.close() }
  } finally { await reader.fiber.dispose(); await f.dispose() }
}, 20_000)

it('keeps a surviving in-flight Source call alive while another family is removed', async () => {
  let calls = 0
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let callSignal: AbortSignal | undefined
  const f = await harness(() => calls++ === 0
    ? { name: 'mnemon_runtime_memory', args: { action: 'add', target: 'memory', content: 'Synthetic in-flight fact.' } }
    : 'Saved.')
  try {
    f.ctx.on('tools/execute', async (execution, next) => {
      if (execution.name === 'mnemon_runtime_memory') {
        callSignal = execution.signal
        entered.resolve()
        await release.promise
      }
      return next()
    })
    const pending = f.turn('Save this synthetic fact.')
    await entered.promise
    await f.releases[2]!()
    expect(f.ctx.tools.getAll()).toHaveLength(4)
    expect(callSignal?.aborted).toBe(false)
    release.resolve()
    await pending
    expect(await f.graph.source('runtime').read('snapshot')).toMatchObject({ entries: [expect.objectContaining({ content: 'Synthetic in-flight fact.' })] })
  } finally { release.resolve(); await f.dispose() }
}, 20_000)

it('keeps global tool families while a workspace View selects only Runtime', async () => {
  const requests: string[][] = []
  const f = await harness(options => {
    requests.push((options.tools ?? []).map(tool => tool.name))
    return 'A narrow workspace View.'
  }, async f => { await f.mount(scoped, { instanceId: 'scoped', config: { sourceKeys: ['source:mnemon-source-runtime'] } }) })
  try {
    await f.turn('Use the narrow synthetic workspace View.')
    expect(requests[0]).toHaveLength(8)
    expect(requests[0]).toContain('mnemon_recall')
    const turn = await f.graph.composableTurns.beginTurn('narrow-view', { storage: 'custom', workspaceId: f.workspace, agentId: f.parent.id, sessionId: f.parent.id })
    expect(turn.view.actionOffers.map(offer => offer.sourceInstanceKey)).toEqual(['source:mnemon-source-runtime'])
    expect(f.ctx.tools.getAll()).toHaveLength(8)
    f.graph.composableTurns.endTurn(turn.turnId)
  } finally { await f.dispose() }
}, 20_000)

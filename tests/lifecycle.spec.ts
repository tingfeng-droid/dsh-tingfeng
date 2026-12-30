import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, realpathSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { assertReleasedPayloadSemantics } from '@deepseek-ai/dsh-session-format-v0-to-v1'
import { MNEMON_PLUGIN_SOURCE } from '../src/host/plugin-message.ts'
import { MemoryExecutions } from '../src/host/memory-executions.ts'
import { resolveConfig } from "../src/host/config.ts"
import type {
  CreateHostAgentOptions,
  HostAgent,
  HostAgentContext,
  HostContextShape,
  HostPreStepDecision,
  HostSession,
  HostSessionEvent,
  HostUserMessage,
} from "../src/host/dsh.ts"
import { MnemonLifecycle, taskRoute } from "../src/host/lifecycle.ts"
import { MemoryCompositionUnavailableError } from '../src/core/generation.ts'
import type { MemoryStrategyWorkflow } from '../src/core/contracts/index.ts'
import { type MnemonSubagentCoordinator } from "../src/host/subagent.ts"
import { sessionLog } from './fixtures/session-log.ts'

type Listener = (...args: unknown[]) => unknown

// A task Agent's directory must exist: DSH 0.2.1 checks it before every step.
const directories = mkdtempSync(join(tmpdir(), 'mnemon-lifecycle-'))
const workspaceTwo = mkdtempSync(join(directories, 'workspace-two-'))
const registryWorkspace = mkdtempSync(join(directories, 'registry-workspace-'))
afterAll(() => rmSync(directories, { recursive: true, force: true }))

function userMessage(text = 'Continue the project'): HostUserMessage {
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

function durableCandidate(filler = 97): HostUserMessage {
  return userMessage(`Please remember this durable architecture rationale: ${'x'.repeat(filler)}`)
}

/** The Layered strategy as published before 0.5.10, declaring nothing, and as it ships now. */
const LAYERED = [
  ['undeclared', undefined],
  ['declared', { 'default-three-tier': ['idle-review', 'runtime-capacity'] }],
] as const satisfies ReadonlyArray<readonly [string, Partial<Record<string, readonly MemoryStrategyWorkflow[]>> | undefined]>

/** The View fields Core takes from the Strategy that composed it, one generation per Strategy. */
function composedBy(typeId: string): { strategyTypeId: string; strategyInstanceKey: string; runtimeGeneration: string } {
  return { strategyTypeId: typeId, strategyInstanceKey: `strategy:${typeId}`, runtimeGeneration: `fixture-generation:${typeId}` }
}

function fixture(config = resolveConfig({ cliPath: '/fake/mnemon' }), options: { directory?: string; sessionId?: string; taskModelRoute?: boolean; workspaces?: Array<{ path: string }>; sessionModel?: { provider: string; model: string; reasoningEffort?: string }; conversationOptions?: { provider: string; model: string; reasoningEffort?: string }; workingDirectory?: { set: (agent: HostAgent, path: string, signal?: AbortSignal) => Promise<string> }; strategyWorkflows?: Partial<Record<string, readonly MemoryStrategyWorkflow[]>> | undefined } = {}) {
  const agentListeners = new Map<string, Listener>()
  const rootListeners = new Map<string, Listener>()
  const agentSections: Array<{ name: string; order: number; text: () => string }> = []
  const agentContexts: Array<{ name: string; order: number; text: () => string }> = []
  const promptAssemblies: Array<{ sections: Array<{ name: string; text: string }>; contexts: Array<{ name: string; text: string }> }> = []
  const events: HostSessionEvent[] = []
  const followup = vi.fn()
  const steer = vi.fn()
  const taskAgents: HostAgent[] = []
  const disposedTaskAgents: string[] = []
  const taskModelRoute = options.taskModelRoute !== false
  const sessionModel = options.sessionModel
  const defaultModel = { currentSelection: vi.fn((): { provider: string; model: string; reasoningEffort?: string } => ({ provider: 'deepseek', model: 'deepseek-chat' })) }
  const llm = {
    listProviders: vi.fn(() => [
      { id: 'deepseek', name: 'DeepSeek' },
      { id: 'openai', name: 'OpenAI' },
    ]),
    listModels: vi.fn(async (provider: string): Promise<Array<{ id: string; name: string; description?: string; inputModalities?: readonly string[] }>> => provider === 'openai'
      ? [{ id: 'gpt-5', name: 'GPT-5', description: 'General reasoning' }]
      : [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }]),
  }
  const agentPresets = {
    resolve: vi.fn(async () => ({ id: 'default' })),
    mount: vi.fn(async () => ({ id: 'default' })),
  }
  // DSH appends an admitted step batch to the Session log and its surface.
  const admit = (listener: Listener): Listener => async (...args) => {
    const decision = await listener(...args) as HostPreStepDecision
    if (decision.kind === 'enter') {
      for (const message of decision.messages) events.push({ type: 'user/message', seq: events.length, data: { ...message } })
    }
    return decision
  }
  const agentCtx = {
    on: vi.fn((name: string, listener: Listener) => {
      agentListeners.set(name, name === 'agent/pre-step' ? admit(listener) : listener)
      return () => agentListeners.delete(name)
    }),
    effect: vi.fn((callback: () => (() => unknown) | void) => {
      const cleanup = callback()
      return () => cleanup?.()
    }),
    get: vi.fn((name: string) => name === 'systemPrompt'
      ? {
          section: (value: { name: string; order: number; text: () => string }) => {
            agentSections.push(value)
            return () => undefined
          },
          context: (value: { name: string; order: number; text: () => string }) => {
            agentContexts.push(value)
            return () => undefined
          },
        }
      : undefined),
  } as unknown as HostAgentContext
  const agent = {
    id: options.sessionId ?? 'session-1',
    status: 'idle',
    ...(options.conversationOptions !== undefined ? { options: options.conversationOptions } : taskModelRoute ? { options: { provider: 'deepseek', model: 'deepseek-chat' } } : {}),
    session: {
      ...sessionLog(events),
      ...(sessionModel === undefined ? {} : { requestHeader: () => ({ config: sessionModel }) }),
    },
    ctx: agentCtx,
    followup,
    steer,
    inject: vi.fn(),
  } satisfies HostAgent
  const coordinator = {
    canReview: vi.fn(() => true),
    checkReviewAccess: vi.fn(async () => true),
    recall: vi.fn(async (_agent, request) => ({ query: request.query, mode: 'smart', results: [] })),
    write: vi.fn(async () => ({ delegated: true, runId: 'write-child', provider: 'spawn', summary: 'No durable memory', action: 'skipped', memoryBodyIds: [] })),
    answer: vi.fn(async () => ({ answer: 'SQLite.', citations: [], delegation: { runId: 'answer-child', provider: 'spawn' } })),
    review: vi.fn(async () => ({ delegated: true, runId: 'review-child', provider: 'fork', summary: 'No durable change', action: 'skipped', memoryBodyIds: [] })),
    maintainMetadata: vi.fn(async () => ({ delegated: true, runId: 'metadata-child', provider: 'spawn', summary: 'updated', updates: [] })),
    archiveDocument: vi.fn(async () => ({ success: true, action: 'archived', document: { id: 'doc-1' } })),
    document: vi.fn(async () => ({ success: true, action: 'created', document: { id: 'doc-2' } })),
    placeProvider: vi.fn(async () => ({ providerId: 'mnemon-native', reason: 'local', confidence: 'high' })),
    snapshot: vi.fn(() => ({ recalls: 0, writes: 0, answers: 0, reviews: 0, failures: 0 })),
  } as unknown as MnemonSubagentCoordinator
  const createTaskAgent = vi.fn(async (options: CreateHostAgentOptions) => {
    const taskCtx = {
      on: vi.fn(() => () => undefined),
      effect: vi.fn((callback: () => (() => unknown) | void) => {
        const cleanup = callback()
        return () => cleanup?.()
      }),
    } as unknown as HostAgentContext
    const taskAgent = {
      id: options.sessionId,
      status: 'idle' as const,
      ...(options.agentOptions === undefined ? {} : { options: options.agentOptions }),
      session: { header: options.meta ?? {}, ...sessionLog() },
      ctx: taskCtx,
      followup: vi.fn(),
      steer: vi.fn(),
      inject: vi.fn(),
    } satisfies HostAgent
    // DSH runs setup on the unpublished Agent, as setup(agent.ctx, agent).
    await options.setup?.(taskCtx, taskAgent)
    taskAgents.push(taskAgent)
    rootListeners.get('agent/created')?.({ agent: taskAgent })
    return {
      agent: taskAgent,
      dispose: vi.fn(async () => {
        disposedTaskAgents.push(taskAgent.id)
        const index = taskAgents.indexOf(taskAgent)
        if (index >= 0) taskAgents.splice(index, 1)
      }),
    }
  })
  const ctx = {
    agents: { get: (id: string) => id === agent.id ? agent : taskAgents.find(candidate => candidate.id === id), roots: () => [agent, ...taskAgents], create: createTaskAgent },
    get: vi.fn((name: string) => name === 'agentDefaultModel' && taskModelRoute
      ? defaultModel
      : name === 'agentPresets'
        ? agentPresets
        : name === 'llm'
          ? llm
          : name === 'workspaceRegistry' && options.workspaces !== undefined
            ? { get: (id: string) => options.workspaces!.find(workspace => workspace.path === id), list: () => options.workspaces! }
            : name === 'workingDirectory'
              ? options.workingDirectory
              : undefined),
    on: vi.fn((name: string, listener: Listener) => {
      rootListeners.set(name, listener)
      return () => rootListeners.delete(name)
    }),
  } as unknown as HostContextShape
  const pinnedTurns = new Map<string, object>()
  const composableTurns = {
    activeTurn: vi.fn(() => [...pinnedTurns.values()].at(-1)),
    beginTurn: vi.fn(async (turnId: string, scope: object) => {
      const turn = turnId.slice(turnId.lastIndexOf(':') + 1)
      const context = { turnId, view: { id: `view-${turn}`, digest: `digest-${turn}`, ...composedBy(config.memoryTopology.strategyId), createdAt: '2026-08-23T00:00:00.000Z',
        projection: [], readGrants: [], routes: [], actionOffers: [] }, scope, startedAt: '2026-08-23T00:00:00.000Z' }
      pinnedTurns.set(turnId, context)
      return context
    }),
    turn: vi.fn((turnId: string) => pinnedTurns.get(turnId)),
    memoryWake: vi.fn((viewId: string) => ({
      viewId,
      viewDigest: viewId.replace('view-', 'digest-'),
      text: `Pinned Wake ${viewId}`,
      sections: [{ layerId: 'runtime', mode: 'eager', text: `Pinned Wake ${viewId}` }],
    })),
    endTurn: vi.fn((turnId: string) => pinnedTurns.delete(turnId)),
  }
  const runtimeBinding = {
    // Each generation holds the definition of the Strategy that composed its Views, as Core's does;
    // a Strategy without a declaration in the test declares none, as the Layered one before 0.5.10.
    forAgent: vi.fn((_agent: HostAgent) => ({ config, directory: options.directory, composableTurns, source: (typeId: string) => ({ read: async (op: string) => op === 'body-directory' ? { items: [{ id: 'default', active: true }] } : {}, mutate: async (op: string) => op === 'archive' ? { action: 'archived', status: 'archived' } : { action: 'added', id: 'mech-1' } }), memoryComposition: { generation: (id: string) => {
      const typeId = id.slice('fixture-generation:'.length)
      const workflows = options.strategyWorkflows?.[typeId]
      return { sourceInstances: () => [], strategy: { instanceKey: `strategy:${typeId}`, definition: { manifest: { typeId, ...(workflows === undefined ? {} : { workflows: [...workflows] }) } } } }
    } } })),
    bindAgentRuntime: vi.fn((_agentId: string, _graph: unknown): (() => void) => () => undefined),
  }
  const runtimeSource = { ...runtimeBinding, executions: new MemoryExecutions(runtimeBinding as never) }
  const lifecycle = new MnemonLifecycle(ctx, coordinator, config, runtimeSource as never)
  const stop = lifecycle.start()

  const assemblePrompt = async (turn: number) => {
    const hasOpenTurn = events.some(event => event.type === 'turn/start' && event.data.turn === turn)
      && !events.some(event => event.type === 'turn/end' && event.data.turn === turn)
    if (!hasOpenTurn) events.push({ type: 'turn/start', data: { turn } })
    const listener = agentListeners.get('system-prompt/assemble')
    if (listener === undefined) throw new Error('system-prompt/assemble listener missing')
    const assembly = {
      sections: agentSections.map(section => ({ name: section.name, text: section.text() })),
      contexts: agentContexts.map(context => ({ name: context.name, text: context.text() })),
      tools: [],
      variables: {},
    }
    const assembled = await listener(assembly, { agent, signal: new AbortController().signal }, async () => assembly) as typeof assembly
    promptAssemblies.push(assembled)
    return assembled
  }
  const preStep = async (messages: HostUserMessage[], turn: number, step = 1): Promise<HostPreStepDecision> => {
    // Match the real DSH order: turn/start -> systemPrompt.assemble -> agent/pre-step.
    await assemblePrompt(turn)
    const listener = agentListeners.get('agent/pre-step')
    if (listener === undefined) throw new Error('pre-step listener missing')
    return await listener({ agent, messages, turn, step, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages })) as HostPreStepDecision
  }
  const turnStopping = async (turn: number) => {
    const listener = agentListeners.get('agent/turn-stopping')
    if (listener === undefined) throw new Error('turn-stopping listener missing')
    await listener({ agent, turn, signal: new AbortController().signal })
    if (!events.some(event => event.type === 'turn/end' && event.data.turn === turn)) {
      const event = { type: 'turn/end', data: { turn } }
      events.push(event)
      agentListeners.get('session/event')?.(agent.session, event)
    }
  }
  return { agent, agentListeners, agentSections, agentContexts, promptAssemblies, events, followup, steer, lifecycle, coordinator, composableTurns, runtimeSource, createTaskAgent, disposedTaskAgents, defaultModel, llm, agentPresets, assemblePrompt, preStep, turnStopping, stop }
}

// The DSH-owned Session codec, resolved exactly as the installed host resolves it.
const requireDsh = createRequire(realpathSync(new URL('../node_modules/@deepseek-ai/dsh/package.json', import.meta.url)))
const { standaloneSession } = await import('./helpers/installed-dsh.ts')

afterEach(() => vi.useRealTimers())

describe('Mnemon DSH lifecycle integration', () => {

  it('retires a superseded memory snapshot through the real pre-step path', () => {
    // Two host rules shape this, both from field reports: a replacement cannot be
    // appended from a `session/event` callback (DSH rejects appends while it is
    // publishing), and a `developer/message` tombstone needs `turn`/`step` that
    // match the open step, which no longer exists once the snapshot's step has
    // closed. So the retirement runs from `preStep` and writes a `user/message`
    // tombstone. Only driving that real path can see either rule.
    const value = fixture()
    const make = (text: string) => ({ type: 'user/message', data: { id: text, role: 'user', content: [{ type: 'text', text }], source: { kind: MNEMON_PLUGIN_SOURCE, form: 'snapshot' } } })
    const at = value.events.length
    value.events.push({ ...make('snapshot-older'), seq: at } as never, { ...make('snapshot-old'), seq: at + 1 } as never)

    // The step that sends a fresh snapshot retires what was visible before it.
    return value.preStep([userMessage()], 1).then(() => {
      expect(value.lifecycle.snapshot().counters.retiredSnapshots).toBeGreaterThan(0)
      value.stop()
    })
  })


  it('emits producer-owned guided context accepted by the published legacy Session migration', async () => {
    const value = fixture(resolveConfig({ recallMode: 'guided', writebackMode: 'guided' }))
    const decision = await value.preStep([userMessage()], 1)
    if (decision.kind !== 'enter') throw new Error('unexpected rejection')
    const messages = decision.messages.filter(message => message.source.kind === MNEMON_PLUGIN_SOURCE)
    expect(messages.map(message => message.source.form)).toEqual(['instructions', 'snapshot'])
    for (const message of messages) {
      expect(message.source).not.toHaveProperty('plugin')
      expect(() => assertReleasedPayloadSemantics({
        type: 'user/message', seq: 0, time: 0, surfaceOp: 'append',
        data: JSON.parse(JSON.stringify(message)),
      }, 0)).not.toThrow()
    }
    value.stop()
  })

  it('persists guided context through the published V4 codec that rejects plugin wrappers', async () => {
    const sessionApi = await import(requireDsh.resolve('@deepseek-ai/dsh-session'))
    const format = await import(requireDsh.resolve('@deepseek-ai/dsh-session-format-v3-to-v4'))
    // DSH 0.3.0 removed `Session.create`; `standaloneSession` builds the same
    // in-memory Session through Session data.
    const session = await standaloneSession('mnemon-source-contract-fixture')
    const value = fixture()
    const decision = await value.preStep([userMessage()], 1)
    if (decision.kind !== 'enter') throw new Error('unexpected rejection')
    const messages = decision.messages.slice(1)
    expect(messages.map(message => message.source.form)).toEqual(['instructions', 'snapshot'])
    for (const message of messages) {
      const event = session.append('user/message', message, { surfaceOp: 'append' })
      expect(format.releasedV4SessionFormatCodec.encodeEvent(event).data.source).toEqual(message.source)
    }
    const artifact = { header: session.header, inheritedEventCount: 0, events: session.snapshotEvents() }
    expect(() => format.restoreReleasedV4Artifact(artifact, sessionApi.KNOWN_SESSION_EVENT_TYPES)).not.toThrow()
    const oldWrapper = { ...artifact.events[0], data: { ...messages[0], source: { kind: 'plugin', plugin: MNEMON_PLUGIN_SOURCE, form: 'instructions' } } }
    expect(() => format.restoreReleasedV4Artifact({ ...artifact, events: [oldWrapper] }, sessionApi.KNOWN_SESSION_EVENT_TYPES))
      .toThrow('format v4 message requires a producer-owned source kind')
    value.stop()
  })

  // Each shape `isMnemonMessageSource` accepts. The bare package name is absent
  // on purpose: the plugin's source kind is `dsh-mnemon`, and a `kind` that is a
  // package name is what the released V4 codec rejects (see the wrapper case
  // above), so it must not be treated as our own message here either.
  const ownSources = [
    { kind: MNEMON_PLUGIN_SOURCE, form: 'instructions' },
    { kind: `plugin:${MNEMON_PLUGIN_SOURCE}`, form: 'instructions' },
    { kind: 'plugin', plugin: MNEMON_PLUGIN_SOURCE, form: 'instructions' },
  ]

  it.each(ownSources)('does not reinject context into a request already owned by Mnemon: %j', async source => {
    const value = fixture()
    const own = { ...userMessage('Previously queued Mnemon context'), source }
    expect(await value.preStep([own], 1)).toEqual({ kind: 'enter', messages: [own] })
    value.stop()
  })

  it.each(ownSources)('recognizes current, migrated and legacy attribution on the durable surface: %j', async source => {
    const value = fixture()
    value.events.push({ type: 'user/message', seq: 0, data: { ...userMessage('Retained Mnemon reminder'), source } })
    ;(value.agent.session as { surface?: { nodes: readonly number[] } }).surface = { nodes: [0] }
    const decision = await value.preStep([userMessage()], 1)
    if (decision.kind !== 'enter') throw new Error('unexpected rejection')
    expect(decision.messages).toHaveLength(2)
    expect(decision.messages.some(message => message.source.form === 'instructions')).toBe(false)
    expect(decision.messages.at(-1)?.source.form).toBe('snapshot')
    value.stop()
  })

  it.each([
    { kind: 'plugin', plugin: 'other-plugin' },
    { kind: 'plugin:dsh-tingfeng-other' },
    { kind: 'other-plugin', plugin: MNEMON_PLUGIN_SOURCE },
  ])('does not let another producer suppress Mnemon context: %j', async source => {
    const value = fixture()
    const other = { ...userMessage('Unrelated producer context'), source }
    value.events.push({ type: 'user/message', seq: 0, data: other })
    ;(value.agent.session as { surface?: { nodes: readonly number[] } }).surface = { nodes: [0] }
    const decision = await value.preStep([other], 1)
    if (decision.kind !== 'enter') throw new Error('unexpected rejection')
    expect(decision.messages[0]).toEqual(other)
    // `toMatchObject`, not `toEqual`: a snapshot source also carries the
    // `sections` the agent loop needs, and this assertion is about which forms
    // arrive and in what order, not about that payload.
    expect(decision.messages.slice(1).map(message => message.source)).toMatchObject([
      { kind: MNEMON_PLUGIN_SOURCE, form: 'instructions' }, { kind: MNEMON_PLUGIN_SOURCE, form: 'snapshot' },
    ])
    value.stop()
  })

    it('re-composes the guided reminder after a rewind drops it from the surface', async () => {
    const value = fixture()
    const forms = (decision: HostPreStepDecision) => decision.kind === 'enter' ? decision.messages.map(message => message.source.form) : []
    expect(forms(await value.preStep([userMessage()], 1))).toEqual([undefined, 'instructions', 'snapshot'])

    // Still visible: a later first step must not duplicate it. The snapshot
    // rides along because this fixture's Wake text is turn-derived.
    expect(forms(await value.preStep([userMessage()], 2))).toEqual([undefined, 'snapshot'])

    // Rewind replaces the surface and drops the reminder. The append-only event
    // log still contains it, which is why presence cannot be read from there.
    value.agent.session.surface = { nodes: [] }
    expect(forms(await value.preStep([userMessage()], 3))).toEqual([undefined, 'instructions', 'snapshot'])
  })

    it('offers an active root Agent to standalone WebUI maintenance when no session is selected', () => {
    const value = fixture()

    expect(value.lifecycle.snapshot()).toMatchObject({
      activeAgents: 1,
      sessionAvailable: true,
      taskAgentAvailable: true,
      current: { sessionId: 'session-1' },
    })
    expect(value.lifecycle.snapshot('missing-session')).toMatchObject({
      sessionAvailable: true,
      current: { sessionId: 'session-1' },
    })
  })

  it('does not advertise task Agent actions when creation has no usable model route', async () => {
    const value = fixture(resolveConfig({ cliPath: '/fake/mnemon' }), { taskModelRoute: false })

    expect(value.lifecycle.snapshot()).toMatchObject({ sessionAvailable: true, taskAgentAvailable: false })
    await expect(value.lifecycle.maintainMetadata('', ['project'], workspaceTwo)).rejects.toThrow('no default provider/model')
    expect(value.createTaskAgent).not.toHaveBeenCalled()
  })

    // Every way the Host starts a task Agent. The maintenance runner also serves memory reconciliation and the
  // runtime memory capacity maintenance that condenses a full user profile before Save to memory adds to it.
  const taskAgentPaths: ReadonlyArray<readonly [string, (lifecycle: MnemonLifecycle) => Promise<unknown>]> = [
    ['runtime memory capacity maintenance and memory reconciliation', lifecycle => lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: workspaceTwo, sessionId: 'session-1' }, new AbortController().signal, async () => 'maintained')],
    ['Ask Agent', lifecycle => lifecycle.answerTask('', 'Which database?', [], workspaceTwo)],
    ['a new Memory Space Provider', lifecycle => lifecycle.placeProviderTask('', { name: 'Release', description: 'Release decisions.' }, { prompt: 'Choose one.', candidates: [], appliedRules: [], selectorBrief: '' }, workspaceTwo)],
    ['Tidy names and descriptions', lifecycle => lifecycle.maintainMetadata('', ['project'], workspaceTwo)],
  ]

  const mechanicalDirectPaths: ReadonlyArray<readonly [string, (lifecycle: MnemonLifecycle) => Promise<unknown>]> = [
    ['Save to memory', lifecycle => lifecycle.superviseTask('session-1', 'Keep the release checklist durable.', 'message-1', workspaceTwo)],
    ['a Document write', lifecycle => lifecycle.mutateDocumentTask('session-1', { action: 'create', title: 'Release', content: 'Checklist.' }, workspaceTwo)],
    ['Document archive', lifecycle => lifecycle.archiveDocument('', 'doc-1', workspaceTwo)],
  ]

  it.each(mechanicalDirectPaths)('runs %s mechanically with zero task Agent creation and zero LLM delegation', async (_path, run) => {
    const value = fixture()
    await run(value.lifecycle)
    expect(value.createTaskAgent).not.toHaveBeenCalled()
    expect(value.disposedTaskAgents).toHaveLength(0)
  })

  it.each(taskAgentPaths)('creates the task Agent for %s with the subagent origin and no conversation lineage (#435)', async (_path, run) => {
    const value = fixture()

    await run(value.lifecycle)

    // DSH's sidebar and ACP session list leave out a session with this origin, the one DSH gives its own subagents.
    expect(value.createTaskAgent).toHaveBeenCalledOnce()
    expect(value.createTaskAgent.mock.calls[0]![0].meta).toEqual({ cwd: workspaceTwo, origin: 'subagent', agentPreset: 'default' })
    expect(value.disposedTaskAgents).toHaveLength(1)
  })

  it('uses rules-only placement for a single eligible Provider without creating a blank task session', async () => {
    const value = fixture()
    const decision = { mode: 'automatic' as const, providerId: 'mnemon-native', decidedBy: 'rules' as const, reason: 'Only provider.', confidence: 'high' as const, candidateProviderIds: ['mnemon-native'], appliedRules: [], decidedAt: '2026-12-30T00:00:00.000Z' }
    ;(value.coordinator as unknown as { rulePlacement: ReturnType<typeof vi.fn> }).rulePlacement = vi.fn(async () => decision)
    const result = await value.lifecycle.placeProviderTask('', { name: 'Release', description: 'Decisions.' }, { prompt: '', candidates: [{ id: 'mnemon-native', label: 'Mnemon Native' } as never], appliedRules: [], selectorBrief: '' }, workspaceTwo)
    expect(result).toBe(decision)
    expect(value.createTaskAgent).not.toHaveBeenCalled()
  })

  it.each([false, true])('runs Runtime maintenance with clean workspace ownership and disposes it on failure=%s', async failed => {
    const value = fixture()
    const operation = vi.fn(async (agent: HostAgent) => {
      expect(agent).not.toBe(value.agent)
      expect(agent.session.header?.cwd).toBe(workspaceTwo)
      expect(agent.session.snapshotEvents()).toEqual([])
      if (failed) throw new Error('model unavailable')
      return 'maintained'
    })
    const result = value.lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: workspaceTwo, sessionId: 'session-1' }, new AbortController().signal, operation)
    if (failed) await expect(result).rejects.toThrow('model unavailable')
    else await expect(result).resolves.toBe('maintained')
    expect(value.createTaskAgent).toHaveBeenCalledOnce()
    expect(value.disposedTaskAgents).toHaveLength(1)
  })

  it('falls back to the workspace registry when a task Agent has no workspace', async () => {
    const value = fixture(undefined, { workspaces: [{ path: registryWorkspace }] })

    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global' }, new AbortController().signal, async agent => agent.session.header?.cwd)

    expect(value.createTaskAgent).toHaveBeenCalledWith(expect.objectContaining({ meta: { cwd: registryWorkspace, origin: 'subagent', agentPreset: 'default' } }))
  })

    it('works from the Host directory when no workspace folder exists, and leaves an existing workspace alone', async () => {
    const gone = join(directories, 'deleted-project')
    const workingDirectory = { set: vi.fn(async (_agent: HostAgent, path: string) => path) }
    const value = fixture(undefined, { workspaces: [{ path: join(directories, 'deleted-registry') }], workingDirectory })

    expect(await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: gone }, new AbortController().signal, async agent => agent.session.header?.cwd)).toBe(gone)
    expect(workingDirectory.set).toHaveBeenCalledWith(expect.anything(), process.cwd(), expect.any(AbortSignal))
    workingDirectory.set.mockClear()
    expect(await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: workspaceTwo }, new AbortController().signal, async agent => agent.session.header?.cwd)).toBe(workspaceTwo)
    expect(workingDirectory.set).not.toHaveBeenCalled()
  })

  it('keeps a missing workspace as the task cwd on a DSH without the working-directory service', async () => {
    const gone = join(directories, 'deleted-project')
    const value = fixture(undefined, { workspaces: [{ path: registryWorkspace }] })

    expect(await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'workspace', workspaceId: gone }, new AbortController().signal, async agent => agent.session.header?.cwd)).toBe(gone)
  })

  it('keeps the first registered workspace for a task without one, and works from an existing folder when it is gone', async () => {
    const firstRegistered = join(directories, 'deleted-registry')
    const workingDirectory = { set: vi.fn(async (_agent: HostAgent, path: string) => path) }
    const value = fixture(undefined, { workspaces: [{ path: firstRegistered }, { path: registryWorkspace }], workingDirectory })

    const cwd = await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global' }, new AbortController().signal, async agent => agent.session.header?.cwd)

    expect(cwd).toBe(firstRegistered)
    expect(workingDirectory.set).toHaveBeenCalledWith(expect.anything(), registryWorkspace, expect.any(AbortSignal))
  })

  it('falls back to the Host working directory when no workspace is known at all', async () => {
    const value = fixture()

    const cwd = await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global' }, new AbortController().signal, async agent => agent.session.header?.cwd)

    expect(cwd).toBe(process.cwd())
    expect(value.createTaskAgent).toHaveBeenCalledWith(expect.objectContaining({ meta: { cwd: process.cwd(), origin: 'subagent', agentPreset: 'default' } }))
  })

  it('uses a fixed Provider and model for independent task Agents when configured', async () => {
    const value = fixture(resolveConfig({
      cliPath: '/fake/mnemon',
      taskAgentModel: { mode: 'fixed', provider: 'openai', model: 'gpt-5' },
    }))

    await value.lifecycle.maintainMetadata('', ['project'], workspaceTwo)

    expect(value.createTaskAgent).toHaveBeenCalledWith(expect.objectContaining({
      agentOptions: { provider: 'openai', model: 'gpt-5', maxTokens: undefined },
    }))
    expect(value.defaultModel.currentSelection).not.toHaveBeenCalled()
  })

  it('lists model Providers concurrently and reports the effective independent task route', async () => {
    const value = fixture()

    await expect(value.lifecycle.taskAgentModels()).resolves.toEqual({
      effective: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      defaultSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      inherited: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      groups: [
        { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] },
        { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5', description: 'General reasoning' }] },
      ],
      failures: [],
    })
    expect(value.llm.listModels).toHaveBeenCalledTimes(2)
  })

  it('preserves first-party model modality metadata in the task Agent catalog', async () => {
    const value = fixture()
    value.llm.listProviders.mockReturnValue([{ id: 'deepseek-official', name: 'DeepSeek' }])
    value.llm.listModels.mockResolvedValue([{
      id: 'deepseek-v4-flash-vision-exp',
      name: 'DeepSeek-V4-Flash-Vision-Exp',
      inputModalities: ['text', 'image'],
    }])

    await expect(value.lifecycle.taskAgentModels()).resolves.toMatchObject({
      groups: [{
        id: 'deepseek-official',
        models: [{
          id: 'deepseek-v4-flash-vision-exp',
          inputModalities: ['text', 'image'],
        }],
      }],
    })
  })

  it('resolves the inherited task route without loading the full model directory', async () => {
    const value = fixture()

    await expect(value.lifecycle.taskAgentModels(false)).resolves.toEqual({
      effective: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      defaultSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      inherited: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      groups: [],
      failures: [],
    })
    expect(value.llm.listProviders).not.toHaveBeenCalled()
    expect(value.llm.listModels).not.toHaveBeenCalled()
  })

  it('keeps the DSH new-session default for an inherited route that does not follow its conversation', async () => {
    const value = fixture(undefined, { sessionModel: { provider: 'ai', model: 'space-bunny' } })

    // The catalog still names the conversation's route, so a page can say what the switch would change.
    await expect(value.lifecycle.taskAgentModels(false, 'session-1')).resolves.toEqual({
      effective: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      defaultSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      session: { provider: 'ai', model: 'space-bunny' },
      inherited: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      groups: [],
      failures: [],
    })
    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global', sessionId: 'session-1' }, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenCalledWith(expect.objectContaining({
      agentOptions: { provider: 'deepseek', model: 'deepseek-chat', maxTokens: undefined },
    }))
  })

  it('preserves the default model reasoning effort for clean skill and maintenance tasks', async () => {
    const value = fixture(undefined, { conversationOptions: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' } })
    value.defaultModel.currentSelection.mockReturnValue({ provider: 'openai', model: 'gpt-5', reasoningEffort: 'low' })

    await value.lifecycle.runSkillTask(workspaceTwo, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'openai', model: 'gpt-5', reasoningEffort: 'low', maxTokens: undefined },
    }))
    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global', sessionId: 'session-1' }, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'openai', model: 'gpt-5', reasoningEffort: 'low', maxTokens: undefined },
    }))
  })

  it('runs a skill on its explicit model without the inherited reasoning effort', async () => {
    const value = fixture(undefined, { conversationOptions: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' } })
    value.defaultModel.currentSelection.mockReturnValue({ provider: 'openai', model: 'gpt-5', reasoningEffort: 'max' })
    const route = { provider: 'chosen-provider', model: 'chosen-model' }

    await value.lifecycle.runSkillTask(workspaceTwo, new AbortController().signal, async task => {
      expect(taskRoute(task)).toEqual(route)
    }, route)
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { ...route, maxTokens: undefined },
    }))
  })

  it('preserves the fallback Agent creation effort when the default model service is unavailable', async () => {
    const value = fixture(undefined, { conversationOptions: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'adapter-defined' } })
    value.defaultModel.currentSelection.mockImplementation(() => { throw new Error('default model unavailable') })

    await value.lifecycle.runSkillTask(workspaceTwo, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'adapter-defined', maxTokens: undefined },
    }))
  })

  it.each([undefined, '', '   '])('does not borrow a conversation effort when the default selection has %j', async reasoningEffort => {
    const value = fixture(undefined, { conversationOptions: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' } })
    value.defaultModel.currentSelection.mockReturnValue({ provider: 'openai', model: 'gpt-5', ...(reasoningEffort === undefined ? {} : { reasoningEffort }) })

    await value.lifecycle.runSkillTask(workspaceTwo, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'openai', model: 'gpt-5', maxTokens: undefined },
    }))
  })

  it('does not copy default reasoning effort onto a fixed task model', async () => {
    const value = fixture(resolveConfig({ cliPath: '/fake/mnemon', taskAgentModel: { mode: 'fixed', provider: 'openai', model: 'gpt-5' } }))
    value.defaultModel.currentSelection.mockReturnValue({ provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' })

    await value.lifecycle.runSkillTask(workspaceTwo, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'openai', model: 'gpt-5', maxTokens: undefined },
    }))
    expect(value.defaultModel.currentSelection).not.toHaveBeenCalled()
  })

  it('follows the conversation that asked for the work once its inherited route is switched to follow it', async () => {
    const value = fixture(resolveConfig({ cliPath: '/fake/mnemon', taskAgentModel: { mode: 'inherit', followConversation: true } }), { sessionModel: { provider: 'ai', model: 'space-bunny', reasoningEffort: 'high' } })

    await expect(value.lifecycle.taskAgentModels(false, 'session-1')).resolves.toEqual({
      effective: { provider: 'ai', model: 'space-bunny', source: 'session' },
      defaultSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      session: { provider: 'ai', model: 'space-bunny' },
      inherited: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      groups: [],
      failures: [],
    })
    // The maintenance a write of that conversation needs, and a task its page asks for, both take its
    // route as DSH gives it to the conversation's own delegated work, reasoning effort included.
    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global', sessionId: 'session-1' }, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'ai', model: 'space-bunny', reasoningEffort: 'high', maxTokens: undefined },
    }))
    await value.lifecycle.maintainMetadata('session-1', ['project'], workspaceTwo)
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'ai', model: 'space-bunny', reasoningEffort: 'high', maxTokens: undefined },
    }))
  })

  it('never borrows another open conversation\'s model, and takes a conversation\'s creation route before its first request', async () => {
    const follow = resolveConfig({ cliPath: '/fake/mnemon', taskAgentModel: { mode: 'inherit', followConversation: true } })
    const value = fixture(follow, { sessionModel: { provider: 'ai', model: 'space-bunny' } })
    const dshDefault = {
      effective: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      defaultSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      inherited: { provider: 'deepseek', model: 'deepseek-chat', source: 'dsh-default' },
      groups: [],
      failures: [],
    }

    // session-1 is open with a route of its own; a conversation that is not, and a caller without one, keep the default.
    await expect(value.lifecycle.taskAgentModels(false, 'session-2')).resolves.toEqual(dshDefault)
    await expect(value.lifecycle.taskAgentModels(false)).resolves.toEqual(dshDefault)
    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global', sessionId: 'session-2' }, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'deepseek', model: 'deepseek-chat', maxTokens: undefined },
    }))
    await value.lifecycle.runRuntimeMaintenanceTask({ storage: 'global' }, new AbortController().signal, async () => 'done')
    expect(value.createTaskAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      agentOptions: { provider: 'deepseek', model: 'deepseek-chat', maxTokens: undefined },
    }))

    // Before its first request, DSH gives a conversation's delegated work the route it was created with; so does the switch.
    const fresh = fixture(follow, { conversationOptions: { provider: 'ai', model: 'starter' } })
    await expect(fresh.lifecycle.taskAgentModels(false, 'session-1')).resolves.toMatchObject({
      effective: { provider: 'ai', model: 'starter', source: 'session' },
      session: { provider: 'ai', model: 'starter' },
    })
    // Half a request header is no route at all.
    await expect(fixture(follow, { sessionModel: { provider: '  ', model: 'space-bunny' } }).lifecycle.taskAgentModels(false, 'session-1')).resolves.toEqual(dshDefault)
  })

  it.each([3_600, 5_000])('waits for a first-party network model directory returning after %i ms', async delay => {
    vi.useFakeTimers()
    const value = fixture()
    value.llm.listProviders.mockReturnValue([{ id: 'deepseek-official', name: 'DeepSeek' }, { id: 'openai', name: 'OpenAI' }])
    value.llm.listModels.mockImplementation(async provider => {
      if (provider === 'deepseek-official') await new Promise(resolve => setTimeout(resolve, delay))
      return [{ id: provider === 'deepseek-official' ? 'deepseek-flash' : 'gpt-5', name: provider }]
    })

    const pending = value.lifecycle.taskAgentModels()
    await vi.advanceTimersByTimeAsync(delay)
    await expect(pending).resolves.toMatchObject({
      groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-flash' }] }, { id: 'openai', models: [{ id: 'gpt-5' }] }],
      failures: [],
    })
    expect(value.llm.listModels).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves a first-party directory failure within the upstream request budget', async () => {
    vi.useFakeTimers()
    const value = fixture()
    value.llm.listProviders.mockReturnValue([{ id: 'deepseek-official', name: 'DeepSeek' }])
    value.llm.listModels.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 5_000))
      throw new Error('provider model directory request timed out')
    })
    const pending = value.lifecycle.taskAgentModels()
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(pending).resolves.toMatchObject({ groups: [], failures: [{ id: 'deepseek-official', message: 'provider model directory request timed out' }] })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still bounds a first-party directory that never settles', async () => {
    vi.useFakeTimers()
    const value = fixture()
    value.llm.listProviders.mockReturnValue([{ id: 'deepseek-official', name: 'DeepSeek' }, { id: 'openai', name: 'OpenAI' }])
    value.llm.listModels.mockImplementation(async provider => provider === 'deepseek-official'
      ? await new Promise<never>(() => {})
      : [{ id: 'gpt-5', name: 'GPT-5' }])
    const pending = value.lifecycle.taskAgentModels()
    await vi.advanceTimersByTimeAsync(6_000)
    await expect(pending).resolves.toMatchObject({
      groups: [{ id: 'openai', models: [{ id: 'gpt-5' }] }],
      failures: [{ id: 'deepseek-official', message: 'model directory timed out after 6 seconds' }],
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('isolates a stalled Provider while keeping the rest of the model catalog usable', async () => {
    vi.useFakeTimers()
    const value = fixture()
    value.llm.listModels.mockImplementation(async provider => provider === 'openai'
      ? await new Promise<never>(() => {})
      : [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }])

    const pending = value.lifecycle.taskAgentModels()
    await vi.advanceTimersByTimeAsync(3_000)

    await expect(pending).resolves.toMatchObject({
      groups: [{ id: 'deepseek', models: [{ id: 'deepseek-chat' }] }],
      failures: [{ id: 'openai', message: 'model directory timed out after 3 seconds' }],
    })
  })

  it('runs Agent Query synthesis under a disposable clean root Agent', async () => {
    const value = fixture()

    await value.lifecycle.answerTask('', 'Which database?', [], workspaceTwo)

    expect(value.createTaskAgent).toHaveBeenCalledWith(expect.objectContaining({
      meta: { cwd: workspaceTwo, origin: 'subagent', agentPreset: 'default' },
      agentOptions: { provider: 'deepseek', model: 'deepseek-chat' },
    }))
    expect(value.coordinator.answer).toHaveBeenCalledWith(expect.objectContaining({
      options: { provider: 'deepseek', model: 'deepseek-chat' },
      session: expect.objectContaining({ header: expect.objectContaining({ cwd: workspaceTwo }) }),
    }), 'Which database?', [], expect.any(AbortSignal))
    expect(value.disposedTaskAgents).toHaveLength(1)
  })

  it('adds one durable optional reminder without repeating it into later turn history', async () => {
    const value = fixture()
    const prompt = userMessage('Aster 发布前需要检查哪些事项？')
    const decision = await value.preStep([prompt], 1)

    expect(decision).toMatchObject({ kind: 'enter' })
    if (decision.kind !== 'enter') throw new Error('unexpected rejection')
    expect(decision.messages).toHaveLength(3)
    expect(decision.messages[1]?.source).toMatchObject({ kind: MNEMON_PLUGIN_SOURCE, form: 'instructions' })
    expect(decision.messages[1]?.content[0]?.text).toBe('[MNEMON] Use mnemon_recall when relevant evidence is missing. Use mnemon_remember or mnemon_runtime_memory for an intended memory change; require a write receipt. Use only ids offered by the current View and follow each Source\'s semantics. Otherwise use none.')
    expect(value.coordinator.recall).not.toHaveBeenCalled()

    const second = await value.preStep([userMessage('Second turn')], 2)
    if (second.kind !== 'enter') throw new Error('unexpected rejection')
    // The reminder is not repeated. The snapshot is present because this
    // fixture derives Wake text from the turn, so turn 2 is a new revision.
    expect(second.messages).toHaveLength(2)
    expect(second.messages.some(message => (message.source as { form?: string }).form === 'instructions')).toBe(false)
    expect(second.messages.at(-1)?.source).toMatchObject({ kind: MNEMON_PLUGIN_SOURCE, form: 'snapshot' })
    expect(value.coordinator.recall).not.toHaveBeenCalled()
    expect(value.lifecycle.snapshot('session-1').counters).toMatchObject({ primes: 1, recallCues: 1, writebackCues: 1 })
  })

                            it('appends a literal View snapshot after the complete shared-context batch without repeating it', async () => {
    const value = fixture()
    const text = 'Keep {{model}}, $HOME and <runtime-context> as quoted memory text.'
    value.composableTurns.memoryWake.mockImplementation(viewId => ({ viewId, viewDigest: 'stable', text, sections: [] }))
    await value.assemblePrompt(1)
    const user = userMessage('Continue')
    const shared = { ...userMessage('Other plugin context'), source: { kind: 'plugin' as const, plugin: 'other-plugin' } }
    const decision = await value.agentListeners.get('agent/pre-step')!({
      agent: value.agent, messages: [user], turn: 1, step: 1, signal: new AbortController().signal,
    }, async () => ({ kind: 'enter', messages: [user, shared] })) as HostPreStepDecision
    expect(value.agent.ctx.on).toHaveBeenCalledWith('agent/pre-step', expect.any(Function), { prepend: true })
    expect(decision.kind === 'enter' && decision.messages.slice(0, 2)).toEqual([user, shared])
    // This Wake publishes no sections, and `form:'snapshot'` requires at least
    // one (agent-loop falls back to no form on an empty array), so an empty
    // section list must surface as `recall`.
    expect(decision.kind === 'enter' && decision.messages.at(-1)).toMatchObject({
      content: [{ type: 'text', text }],
      source: { kind: MNEMON_PLUGIN_SOURCE, form: 'recall' },
    })
    if (decision.kind === 'enter') expect(decision.messages.at(-1)?.source).not.toHaveProperty('summary')
    await value.turnStopping(1)
    const next = await value.preStep([user], 2)
    expect(next.kind === 'enter' && next.messages).toEqual([user])
    value.stop()
  })

  it('pins one immutable Wake across every model step and releases it at the turn boundary', async () => {
    const value = fixture()
    // The snapshot is no longer a shared runtime-context contribution.
    expect(value.agentContexts).toHaveLength(0)

    const first = await value.preStep([userMessage('First step')], 7, 1)
    expect(value.promptAssemblies[0]?.contexts).toEqual([])
    expect(first.kind === 'enter' && first.messages.at(-1)?.content).toEqual([{ type: 'text', text: 'Pinned Wake view-7' }])
    expect(value.composableTurns.beginTurn).toHaveBeenCalledOnce()
    expect(value.runtimeSource.bindAgentRuntime).toHaveBeenCalledOnce()
    expect(value.composableTurns.beginTurn).toHaveBeenCalledWith('session-1:7', {
      storage: 'global',
      sessionId: 'session-1',
      agentId: 'session-1',
    }, 'agent.root-turn', expect.any(AbortSignal))

    const continuation = await value.preStep([userMessage('Tool continuation')], 7, 2)
    expect(continuation.kind === 'enter' && continuation.messages).toHaveLength(1)
    expect(value.composableTurns.beginTurn).toHaveBeenCalledOnce()

    await value.turnStopping(7)
    expect(value.composableTurns.endTurn).toHaveBeenCalledWith('session-1:7')
    expect(value.composableTurns.turn('session-1:7')).toBeUndefined()

    const next = await value.preStep([userMessage('Next turn')], 8, 1)
    expect(next.kind === 'enter' && next.messages.at(-1)?.content).toEqual([{ type: 'text', text: 'Pinned Wake view-8' }])
    expect(value.composableTurns.beginTurn).toHaveBeenCalledTimes(2)
  })

  it('can cue recall and remember independently', async () => {
    const value = fixture(resolveConfig({ recallMode: 'guided', writebackMode: 'guided' }))
    await value.preStep([userMessage()], 1)
    const recallOnly = fixture(resolveConfig({ recallMode: 'guided', writebackMode: 'off' }))
    const recallDecision = await recallOnly.preStep([userMessage()], 1)
    expect(recallDecision.kind).toBe('enter')
    const recallText = (recallDecision as { messages: HostUserMessage[] }).messages[1]?.content[0]?.text ?? ''
    expect(recallText).toContain('mnemon_recall')
    expect(recallText).not.toContain('mnemon_remember or')
    const rememberOnly = fixture(resolveConfig({ recallMode: 'off', writebackMode: 'guided' }))
    const rememberDecision = await rememberOnly.preStep([userMessage()], 1)
    const rememberText = (rememberDecision as { messages: HostUserMessage[] }).messages[1]?.content[0]?.text ?? ''
    expect(rememberText).toContain('mnemon_remember')
  })

  it('does not suggest View writes when the existing writeEnabled preference is false', async () => {
    const value = fixture(resolveConfig({ writeEnabled: false, writebackMode: 'guided', recallMode: 'guided' }))
    const decision = await value.preStep([userMessage()], 1)
    const text = (decision as { messages: HostUserMessage[] }).messages[1]?.content[0]?.text ?? ''
    expect(text).toContain('mnemon_recall')
    expect(text).not.toContain('for an intended memory change')
    void value
  })

  it('keeps disabled lifecycle hooks out of model input while retaining manual supervision', async () => {
    const value = fixture(resolveConfig({ lifecycleEnabled: false, recallMode: 'off', writebackMode: 'off' }))
    const prompt = userMessage()
    const decision = await value.preStep([prompt], 1)
    expect(decision).toEqual({ kind: 'enter', messages: [prompt] })
    expect(value.composableTurns.beginTurn).toHaveBeenCalledOnce()
    expect(value.steer).not.toHaveBeenCalled()
    await expect(value.lifecycle.supervise('session-1', 'Durable preference')).resolves.toMatchObject({ delegated: false })
  })
})
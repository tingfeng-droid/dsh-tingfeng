import { Context } from '@deepseek-ai/cordis'
import { createVolatile } from '@deepseek-ai/cosmokit'
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import { describe, expect, it, vi } from 'vitest'
import { MemoryCompositionUnavailableError } from '../src/core/generation.ts'
import { resolveConfig } from '../src/host/config.ts'
import type { HostAgent, HostContextShape, HostSessionEvent } from '../src/host/dsh.ts'
import { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { MemoryExecutions } from '../src/host/memory-executions.ts'
import type { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { sessionLog } from './fixtures/session-log.ts'

/**
 * Whether the running DSH SystemPrompt declares `toolOrder` as a volatile config
 * reference. DSH 0.4 added the `.volatile()` marker to its schema; 0.3.0 keeps
 * that field a plain array. Read from the schema itself so the spec composes
 * whichever host it is actually running against.
 */
function toolOrderVolatile(): boolean {
  const schema = (SystemPrompt as unknown as { Config?: { dict?: Record<string, { meta?: { volatile?: boolean } }> } }).Config
  return schema?.dict?.toolOrder?.meta?.volatile === true
}

function setup() {
  const agentContext = new Context()
  // DSH 0.3.0's Config makes both persona templates required `Volatile<string>`
  // references (each assembly reads the current value); 0.2.x accepted a bare `{}`.
  // DSH 0.4 makes `includeHarnessIdentity`, `includeRuntimeContext` and `toolOrder` required
  // `Volatile` config references as well; the defaults mirror SystemPrompt's own schema.
  const volatile = <T>(value: T) => createVolatile(value)
  const persona = (text: string) => volatile(text)
  const prompt = new SystemPrompt(agentContext, {
    includeHarnessIdentity: volatile(true),
    includeRuntimeContext: volatile(true),
    personaPrefix: persona(''),
    personaSuffix: persona(''),
    // DSH 0.4 made `toolOrder` a required `Volatile`; its schema wraps a plain
    // array and its defaults mirror SystemPrompt's own schema. A 0.3.0
    // SystemPrompt keeps it a plain `string[] | undefined` (schema `meta.volatile`
    // absent) and its `validateToolOrder` would throw "toolOrder is not iterable"
    // on a Volatile wrapper — so only wrap it when the running schema says so.
    ...(toolOrderVolatile() ? { toolOrder: volatile(undefined) } : {}),
    // The conditional spread covers both schema generations, which no single
    // static type expresses; the constructor's own runtime validation is the
    // contract under test here.
  } as ConstructorParameters<typeof SystemPrompt>[1])
  const events: HostSessionEvent[] = [{ type: 'turn/start', data: { turn: 1 } }]
  const agent = {
    id: 'real-prompt-session',
    status: 'running',
    session: { ...sessionLog(events) },
    ctx: agentContext as never,
    followup: vi.fn(),
    steer: vi.fn(),
    inject: vi.fn(),
  } satisfies HostAgent
  const config = resolveConfig({ cliPath: '/fake/mnemon' })
  const pinnedTurns = new Map<string, object>()
  const composableTurns = {
    beginTurn: vi.fn(async (turnId: string, scope: object) => {
      const context = {
        turnId,
        view: {
          id: 'view-first-turn', digest: 'digest-first-turn', runtimeGeneration: 'generation:first',
          createdAt: '2026-08-23T00:00:00.000Z', strategyTypeId: 'default-three-tier', strategyInstanceKey: 'strategy:default',
          projection: [{ id: 'runtime:first', sourceInstanceKey: 'source:runtime', mode: 'eager', text: 'First-turn Wake', revision: 'r1' }],
          routes: [], actionOffers: [], readGrants: [], diagnostics: [],
        },
        scope,
        startedAt: '2026-08-23T00:00:00.000Z',
      }
      pinnedTurns.set(turnId, context)
      return context
    }),
    turn: vi.fn((turnId: string) => pinnedTurns.get(turnId)),
    memoryWake: vi.fn(() => ({
      viewId: 'view-first-turn',
      viewDigest: 'digest-first-turn',
      text: 'First-turn Wake',
      sections: [{ layerId: 'runtime', mode: 'eager', text: 'First-turn Wake' }],
    })),
    endTurn: vi.fn((turnId: string) => pinnedTurns.delete(turnId)),
  }
  const binding = {
    forAgent: vi.fn(() => ({ config, composableTurns, memoryComposition: { generation: () => ({ sourceInstances: () => [] }) } })),
    bindAgentRuntime: vi.fn(() => vi.fn()),
  }
  const runtimeSource = { ...binding, executions: new MemoryExecutions(binding as never) }
  const coordinator = { snapshot: vi.fn(() => ({ recalls: 0, writes: 0, answers: 0, reviews: 0, failures: 0 })) } as unknown as MnemonSubagentCoordinator
  const host = {
    agents: { get: (id: string) => id === agent.id ? agent : undefined, roots: () => [agent] },
    on: vi.fn(() => vi.fn()),
  } as unknown as HostContextShape
  const lifecycle = new MnemonLifecycle(host, coordinator, config, runtimeSource as never)
  return { agent, events, prompt, composableTurns, runtimeSource, lifecycle }
}

describe('Mnemon lifecycle with the real DSH SystemPrompt', () => {
  it('pins and injects the first-turn Wake inside the awaited assembly boundary', async () => {
    const { agent, prompt, composableTurns, runtimeSource, lifecycle } = setup()
    const stop = lifecycle.start()

    const assembly = await prompt.assemble({ agent, signal: new AbortController().signal } as never)

    expect(composableTurns.beginTurn).toHaveBeenCalledWith('real-prompt-session:1', {
      storage: 'global',
      sessionId: 'real-prompt-session',
      agentId: 'real-prompt-session',
    }, 'agent.root-turn', expect.any(AbortSignal))
    expect(assembly.sections.some(section => section.name === 'mnemon:runtime-memory-protocol')).toBe(false)
    // The Wake no longer travels as a shared runtime-context contribution; it is
    // appended as a dsh-tingfeng message so it cannot invalidate other plugins' context.
    expect(assembly.contexts).not.toContainEqual(expect.objectContaining({ name: 'mnemon:runtime-memory' }))
    expect(runtimeSource.bindAgentRuntime).toHaveBeenCalledOnce()
    expect(lifecycle.memoryView(agent.id)).toMatchObject({ id: 'view-first-turn', state: 'active', memoryText: 'First-turn Wake', turn: 1 })
    stop()
    expect(composableTurns.endTurn).toHaveBeenCalledWith('real-prompt-session:1')
  })

  it('assembles a turn without memory while no composition serves, then pins again', async () => {
    const { agent, events, prompt, composableTurns, lifecycle } = setup()
    const pin = composableTurns.beginTurn.getMockImplementation()!
    composableTurns.beginTurn.mockRejectedValue(new MemoryCompositionUnavailableError({
      state: 'incomplete', contributionRevision: 2, sourceInstanceKeys: [],
      diagnostics: [{ code: 'missing-strategy', message: 'No Memory Strategy contribution is installed.' }],
    }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const stop = lifecycle.start()
    try {
      const assembly = await prompt.assemble({ agent, signal: new AbortController().signal } as never)
      // A later step of the same turn keeps the turn without memory.
      await prompt.assemble({ agent, signal: new AbortController().signal } as never)

      expect(composableTurns.beginTurn).toHaveBeenCalledOnce()
      expect(assembly.contexts).not.toContainEqual(expect.objectContaining({ name: 'mnemon:runtime-memory' }))
      expect(lifecycle.memoryView(agent.id)).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('No Memory Strategy contribution is installed.'))

      events.push({ type: 'turn/end', data: { turn: 1 } }, { type: 'turn/start', data: { turn: 2 } })
      composableTurns.beginTurn.mockImplementation(pin)
      await prompt.assemble({ agent, signal: new AbortController().signal } as never)
      expect(lifecycle.memoryView(agent.id)).toMatchObject({ id: 'view-first-turn', state: 'active', turn: 2 })
    } finally {
      stop()
      warn.mockRestore()
    }
  })

  it('still fails a turn whose View preparation fails for another reason', async () => {
    const { agent, prompt, composableTurns, lifecycle } = setup()
    composableTurns.beginTurn.mockRejectedValue(new Error('Strategy compose failed'))
    const stop = lifecycle.start()
    try {
      await expect(prompt.assemble({ agent, signal: new AbortController().signal } as never)).rejects.toThrow('Strategy compose failed')
    } finally { stop() }
  })
})

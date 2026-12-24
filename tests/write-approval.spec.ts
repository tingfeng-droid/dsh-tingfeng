import { describe, expect, it, vi } from 'vitest'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import { registerMemoryWriteApproval } from '../src/host/write-approval.ts'
import type { HostContextShape, ToolExecution } from '../src/host/dsh.ts'
import { Config as ConfigSchema, resolveConfig } from '../src/host/config.ts'

interface Harness { listener?: (execution: ToolExecution, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision>; dispose: ReturnType<typeof vi.fn> }

function harness(options: { confirm: boolean; session?: boolean; policy?: string }): { ctx: HostContextShape; f: Harness; run: (name: string, next?: () => Promise<PreToolDecision>) => Promise<PreToolDecision> } {
  const f: Harness = { dispose: vi.fn() }
  const approvalService = options.policy === undefined ? undefined : {
    effectivePolicy: () => options.policy,
  }
  const ctx = {
    get: (name: string) => name === 'approval' ? approvalService : undefined,
    on: (name: string, listener: never) => {
      if (name === 'tools/pre-execute') f.listener = listener as never
      return f.dispose
    },
  } as unknown as HostContextShape
  const session = { snapshotEvents: () => [] } as never
  const runtime = { config: { confirmMemoryWrites: options.confirm } } as never
  const dispose = registerMemoryWriteApproval(ctx, runtime)
  expect(dispose).toBe(f.dispose)
  expect(f.listener).toBeTypeOf('function')
  return {
    ctx, f,
    run: async (name, next = async () => ({ kind: 'allow' })) => f.listener!({
      name, signal: new AbortController().signal,
      ...(options.session === false ? {} : { agent: { session } }),
    } as unknown as ToolExecution, next),
  }
}

describe('native memory write confirmation (#140/#775)', () => {
  it('is off by default and never touches non-write tools or reads', async () => {
    expect(resolveConfig({}).confirmMemoryWrites).toBe(false)
    // The settings form validates writes through the Config schema; the field must be declared there.
    expect(ConfigSchema({}).confirmMemoryWrites).toBe(false)
    expect(ConfigSchema({ confirmMemoryWrites: true }).confirmMemoryWrites).toBe(true)
    const off = harness({ confirm: false })
    expect(await off.run('mnemon_remember')).toEqual({ kind: 'allow' })
    const on = harness({ confirm: true })
    expect(await on.run('mnemon_view_route')).toEqual({ kind: 'allow' })
    expect(await on.run('mnemon_recall')).toEqual({ kind: 'allow' })
    expect(await on.run('some_unrelated_write_tool')).toEqual({ kind: 'allow' })
  })

  it.each(['mnemon_runtime_memory', 'mnemon_remember', 'mnemon_forget', 'mnemon_view_action', 'mnemon_document_create', 'mnemon_document_manage', 'mnemon_memory_body_create'])('asks the Host approval pipeline before a %s write runs', async name => {
    const f = harness({ confirm: true })
    expect(await f.run(name)).toMatchObject({ kind: 'ask', reason: 'Mnemon memory writes require confirmation.' })
  })

  it('preserves an earlier denial or ask and cancellation instead of overwriting it', async () => {
    const f = harness({ confirm: true })
    expect(await f.run('mnemon_remember', async () => ({ kind: 'deny', reason: 'policy denied' }))).toEqual({ kind: 'deny', reason: 'policy denied' })
    expect(await f.run('mnemon_remember', async () => ({ kind: 'ask', reason: 'earlier ask' }))).toEqual({ kind: 'ask', reason: 'earlier ask' })
    expect(await f.run('mnemon_remember', async () => ({ kind: 'cancel' }))).toEqual({ kind: 'cancel' })
    const cancelled = new AbortController(); cancelled.abort()
    await expect(f.f.listener!({ name: 'mnemon_remember', signal: cancelled.signal } as ToolExecution, async () => ({ kind: 'allow' }))).rejects.toThrow()
  })

  it('denies with an explicit confirmWrites + approval policy never reason instead of opening a doomed prompt', async () => {
    const f = harness({ confirm: true, policy: 'never' })
    const decision = await f.run('mnemon_runtime_memory')
    expect(decision).toMatchObject({ kind: 'deny' })
    expect((decision as { reason: string }).reason).toContain('confirmWrites')
    expect((decision as { reason: string }).reason).toContain('never')
    expect((decision as { reason: string }).reason).not.toContain('the user rejected tool')
    // Ask is the normal path once the policy allows prompts again.
    const again = harness({ confirm: true, policy: 'ask' })
    expect(await again.run('mnemon_runtime_memory')).toMatchObject({ kind: 'ask' })
  })

  it('keeps a session override path when the approval service exposes overrideOf instead of effectivePolicy', async () => {
    const ctx = {
      get: (name: string) => name === 'approval' ? { overrideOf: (session: { id: string }) => session.id === 'locked' ? 'never' : undefined } : undefined,
      on: (_name: string, listener: never) => { f.listener = listener as never; return f.dispose },
    } as unknown as HostContextShape
    const f: { listener?: (execution: ToolExecution, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision>; dispose: ReturnType<typeof vi.fn> } = { dispose: vi.fn() }
    registerMemoryWriteApproval(ctx, { config: { confirmMemoryWrites: true } } as never)
    const exec = (id: string) => ({ name: 'mnemon_remember', signal: new AbortController().signal, agent: { session: { id } } }) as unknown as ToolExecution
    expect(await f.listener!(exec('locked'), async () => ({ kind: 'allow' }))).toMatchObject({ kind: 'deny' })
    expect(await f.listener!(exec('free'), async () => ({ kind: 'allow' }))).toMatchObject({ kind: 'ask' })
  })

  it('coexists with skillGate without disabling either gate', async () => {
    const f = harness({ confirm: true })
    expect(f.f.listener).toBeDefined()
    // The write approval is an ask decision in pre-execute; skillGate is a
    // separate monotonic guard on the same tools, so both remain installed.
    const skillGate = await import('../src/host/skill-gate.ts')
    const gate = new skillGate.SkillGate({ enabled: true })
    const refused = gate.guard({ name: 'mnemon_remember', arguments: {}, signal: new AbortController().signal } as ToolExecution)
    expect(refused).toBe(skillGate.GATE_INSTRUCTION)
    expect(await f.run('mnemon_remember')).toMatchObject({ kind: 'ask' })
  })
})

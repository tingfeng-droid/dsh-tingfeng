import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostAgent, HostContextShape, ToolDefinition } from '../src/host/dsh.ts'
import type { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'
import { createRuntimeGraph } from '../src/host/runtime.ts'
import { createReadHandler, createWriteHandler } from '../src/host/rpc.ts'
import { compositionFixture } from './fixtures/composition.ts'

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => { for (const run of cleanup.splice(0).reverse()) await run() })

function agent(id: string, cwd: string, parentSession?: string) {
  const ctx = {
    on: (_event: string, _handler: (arg: unknown) => unknown) => () => {},
    effect: (callback: () => () => unknown) => { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
    tools: { guard: vi.fn(() => () => {}), restrict: vi.fn(() => () => {}) },
  }
  return {
    id, status: 'idle', session: { header: { cwd, ...(parentSession === undefined ? {} : { origin: 'subagent', parentSession }) } },
    ctx, followup: vi.fn(), steer: vi.fn(), inject: vi.fn(),
  }
}

describe('workspace exclusion on a host runtime (#639/#831)', () => {
  it('marks an excluded root and different-cwd child, denies memory tools and RPC, and resumes after removal while retaining data', async () => {
    const agents = new Map<string, HostAgent>()
    const f = await compositionFixture({}, { agents: { get: id => agents.get(id) } })
    cleanup.push(() => f.dispose())
    const other = join(f.root, 'other-workspace'); mkdirSync(other)
    await f.graph.source('runtime').mutate('mutate', { action: 'add', target: 'memory', content: 'Synthetic retained workspace fact.' })

    const root = agent('excluded-parent', f.workspace) as unknown as HostAgent
    const child = agent('excluded-child', other, 'excluded-parent') as unknown as HostAgent
    agents.set(root.id, root); agents.set(child.id, child)
    const live = f.live
    // A saved setting arrives as a swapped graph, the same path the live runtime uses.
    live.swap(createRuntimeGraph({ ...f.config, excludedWorkspaces: [f.workspace] }, f.workspace, f.extensions))

    expect(live.memoryParticipation(root).excluded).toBe(true)
    expect(live.memoryParticipation(child).excluded).toBe(true)
    expect(live.workspaceParticipation(f.workspace)).toEqual({ excluded: true })
    expect(live.workspaceParticipation(other)).toEqual({ excluded: false })

    const coordinator = new MnemonSubagentCoordinator({} as never, live, undefined, undefined, undefined)
    cleanup.push(async () => { await coordinator.dispose() })
    const catalog: ToolDefinition[] = []
    registerTools({ tools: { register: (tool: ToolDefinition) => { catalog.push(tool); return () => {} } } } as unknown as HostContextShape, live, coordinator, f.extensions)
    const tool = catalog.find(candidate => candidate.name === 'mnemon_runtime_memory')!
    const executeTool = (args: Record<string, unknown>, exec: unknown) => Promise.resolve().then(() => (tool.execute as (value: unknown, execution: unknown) => unknown)(args, exec))
    await expect(executeTool({ action: 'add', target: 'memory', content: 'Must not be saved.' }, { agent: root, signal: new AbortController().signal }))
      .rejects.toThrow(/excludedWorkspaces/u)
    await expect(Promise.resolve().then(() => coordinator.runtime(child, { action: 'add', target: 'memory', content: 'Must not be saved.' }, new AbortController().signal)))
      .rejects.toThrow(/excludedWorkspaces/u)
    await expect(Promise.resolve().then(() => coordinator.recall(root, { query: 'Synthetic retained' } as never, new AbortController().signal)))
      .rejects.toThrow(/excludedWorkspaces/u)

    const lifecycle = { workspaceRoot: () => f.workspace, snapshot: () => ({ enabled: true, taskAgentAvailable: false }), turnActivities: () => ({ cursor: 0, activities: [] }), assistantMessage: () => null } as unknown as MnemonLifecycle
    const status = await createReadHandler(live, lifecycle)('status', { workspaceId: 'workspace', sessionId: root.id })
    expect(status).toMatchObject({ ok: true, value: { participation: { excluded: true }, writeEnabled: false } })
    expect((status as { ok: true; value: { workspaceContext?: { participation?: { excluded?: boolean } } } }).value.workspaceContext?.participation).toEqual({ excluded: true })
    const blockedWrite = await createWriteHandler(live, lifecycle)('runtime-memory', { workspaceId: 'workspace', action: 'add', target: 'memory', content: 'Must not be saved.' })
    expect(blockedWrite).toMatchObject({ ok: false, error: { message: expect.stringContaining('excludedWorkspaces') } })
    const retained = JSON.stringify(await live.snapshot().source('runtime').read('snapshot'))
    expect(retained).not.toContain('Must not be saved.')
    expect(retained).toContain('Synthetic retained workspace fact.')

    // Removing the exclusion restores memory participation for the same live root and child while data stays.
    live.swap(createRuntimeGraph({ ...f.config, excludedWorkspaces: [] }, f.workspace, f.extensions))
    expect(live.memoryParticipation(root).excluded).toBe(false)
    expect(live.memoryParticipation(child).excluded).toBe(false)
    // The tool is no longer refused by the exclusion gate (it still needs a pinned turn like any normal write).
    await expect(executeTool({ action: 'add', target: 'memory', content: 'Restored fact.' }, { agent: root, signal: new AbortController().signal }))
      .rejects.not.toThrow(/excludedWorkspaces/u)
    await live.snapshot().source('runtime').mutate('mutate', { action: 'add', target: 'memory', content: 'Restored fact.' })
    const snapshot = JSON.stringify(await live.forAgent(root).source('runtime').read('snapshot'))
    expect(snapshot).toContain('Synthetic retained workspace fact.')
    expect(snapshot).toContain('Restored fact.')
  })
})

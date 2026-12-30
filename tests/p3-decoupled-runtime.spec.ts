import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeMemorySnapshot } from 'dsh-tingfeng-source-runtime/contracts'
import type { HostAgent, HostContextShape, HostSubagentsService, ToolDefinition, ToolExecution } from '../src/host/dsh.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { GATE_INSTRUCTION, SkillGate } from '../src/host/skill-gate.ts'
import { registerTools } from '../src/host/tools.ts'
import { compositionFixture } from './fixtures/composition.ts'
import { sessionLog } from './fixtures/session-log.ts'

const fixtures: Awaited<ReturnType<typeof compositionFixture>>[] = []
afterEach(async () => { for (const f of fixtures.splice(0)) await f.dispose() })

async function fixture() {
  const f = await compositionFixture()
  fixtures.push(f)
  await f.memorySpace()
  await f.graph.source('runtime').mutate('mutate', { action: 'add', target: 'memory', content: 'Existing durable fact.' })
  const coordinator = new MnemonSubagentCoordinator({ start: async () => undefined } as unknown as HostSubagentsService, f.live)
  const tools = new Map<string, ToolDefinition>()
  registerTools({ tools: { register: (tool: ToolDefinition) => { tools.set(tool.name, tool); return () => { tools.delete(tool.name) } } } } as unknown as HostContextShape, f.live, coordinator, f.extensions)
  const root = { id: 'p3-root', session: { header: { cwd: f.workspace }, ...sessionLog() } } as unknown as HostAgent
  return { ...f, root, execute: (name: string, input: Record<string, unknown>) => tools.get(name)!.execute(input as never, { agent: root, signal: new AbortController().signal }) }
}

describe('P3-1 hot-memory writes remain protected without a pinned View', () => {
  it('keeps the skillGate interception and only writes after the skill is read', async () => {
    const f = await fixture()
    const gate = new SkillGate({ enabled: true })
    gate.beginTurn(1)
    const call: ToolExecution = {
      name: 'mnemon_runtime_memory',
      arguments: { action: 'add', target: 'memory', content: 'Gated unpinned fact.' },
      agent: f.root,
      signal: new AbortController().signal,
    } as ToolExecution
    const refusal = gate.guard(call)
    expect(refusal).toBe(GATE_INSTRUCTION)
    // Simulate the host refusing the call: the file stays unchanged.
    expect((await f.graph.source('runtime').read<RuntimeMemorySnapshot>('snapshot')).entries.map(entry => entry.content)).toEqual(['Existing durable fact.'])
    gate.noteSkillRead()
    expect(gate.guard(call)).toBeUndefined()
    await expect(f.execute('mnemon_runtime_memory', { action: 'add', target: 'memory', content: 'Allowed unpinned fact.' }))
      .resolves.toMatchObject({ added: 'Allowed unpinned fact.' })
    const snapshot = await f.graph.source('runtime').read<RuntimeMemorySnapshot>('snapshot')
    expect(snapshot.entries.map(entry => entry.content)).toEqual(['Existing durable fact.', 'Allowed unpinned fact.'])
    expect(readFileSync(snapshot.targets.memory.markdownPath, 'utf8')).toContain('Allowed unpinned fact.')
  })
})

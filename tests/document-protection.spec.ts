import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostAgent, HostContextShape, ToolDefinition, ToolExecution } from '../src/host/dsh.ts'
import type { Config } from '../src/host/config.ts'
import { registerTools } from '../src/host/tools.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { agentScope } from '../src/host/runtime.ts'
import { compositionFixture } from './fixtures/composition.ts'

const releases: Array<() => Promise<void>> = []
afterEach(async () => { for (const release of releases.splice(0).reverse()) await release() })

async function fixture(options: Config = {}) {
  const f = await compositionFixture({ writeEnabled: true, cliPath: '', ...options })
  releases.push(f.dispose)
  const root = { id: 'root', session: { header: { cwd: f.workspace } } } as HostAgent
  const registered: ToolDefinition[] = []
  const delegateSpy = vi.fn()
  const coordinator = { delegate: delegateSpy } as unknown as MnemonSubagentCoordinator
  const overriddenConfig = { ...f.config, writeEnabled: options.writeEnabled ?? true }
  const runtimeSource = Object.create(f.live, { config: { value: overriddenConfig } }) as typeof f.live
  registerTools({ tools: { register: (tool: ToolDefinition) => { registered.push(tool); return () => {} } } } as unknown as HostContextShape, runtimeSource, coordinator, f.extensions)
  const documents = f.graph.source('documents')
  let seq = 0
  const begin = async (agent: HostAgent = root) => {
    seq += 1
    return f.graph.composableTurns.beginTurn(`${agent.id}:doc-${seq}`, agentScope(agent, f.config), 'test')
  }
  const tool = registered.find(item => item.name === 'mnemon_document_manage')!
  const exec = async (args: Record<string, unknown>, signal = new AbortController().signal): Promise<Record<string, unknown>> =>
    await tool.execute(args as never, { agent: root, signal } as ToolExecution) as Record<string, unknown>
  return { ...f, root, coordinator, delegateSpy, documents, registered, begin, tool, exec }
}

describe('mnemon_document_manage direct Source writes (P1-9)', () => {
  it('creates through the offered Source Action without delegating and returns a compact receipt without body or paths', async () => {
    const f = await fixture()
    await f.begin()
    const content = '# Deployment plan\n\nKeep exact text  and ```ts\nconst a = 1\n```\n尾部原样'
    const receipt = await f.exec({ action: 'create', title: 'Deployment plan', content, description: 'Plan', sourcePaths: ['README.md'] }) as { document?: Record<string, unknown>; documents?: { active: number }; snapshot?: unknown }
    expect(receipt.document).toBeDefined()
    expect(receipt.snapshot).toBeUndefined()
    expect(receipt.document?.['content']).toBeUndefined()
    expect(receipt.document?.['path']).toBeUndefined()
    expect(receipt.document?.['filename']).toBeUndefined()
    expect(receipt.documents?.active).toBe(1)

    const stored = await f.documents.read<{ id: string; content: string; sessionIds?: string[] }>('document', { id: receipt.document?.['id'] })
    expect(stored.content).toBe(content)
    if (stored.sessionIds !== undefined) expect(stored.sessionIds).toContain('root')
    expect(f.delegateSpy).not.toHaveBeenCalled()
  })

  it('updates via the manage Source Action with sessionIds and archives mechanically via Source mutate', async () => {
    const f = await fixture()
    await f.begin()
    const created = await f.exec({ action: 'create', title: 'Runbook', content: 'Original body' }) as { document: { id: string; revision: number } }
    const id = created.document.id

    const updated = await f.exec({ action: 'update', id, content: 'Revised exact body  with spaces' }) as { document: { id: string; revision: number } }
    expect(updated.document.id).toBe(id)
    expect(updated.document.revision).toBe(created.document.revision + 1)
    const stored = await f.documents.read<{ content: string }>('document', { id })
    expect(stored.content).toBe('Revised exact body  with spaces')

    const archived = await f.exec({ action: 'archive', id }) as { action?: string; document?: { status?: string }; snapshot?: unknown }
    expect(archived.document?.status ?? archived.action).toBeDefined()
    const after = await f.documents.read<{ status: string }>('document', { id })
    expect(after.status).toBe('archived')
    expect(f.delegateSpy).not.toHaveBeenCalled()
  })

  it('rejects invalid arguments and unknown documents without disguising failure as success', async () => {
    const f = await fixture()
    await f.begin()
    await expect(f.exec({ action: 'create', title: 'Missing content' })).rejects.toThrow('title and content are required')
    await expect(f.exec({ action: 'update' })).rejects.toThrow('document id is required')
    await expect(f.exec({ action: 'update', id: 'no-such-doc', content: 'x' })).rejects.toThrow()
    await expect(f.exec({ action: 'archive', id: '' })).rejects.toThrow('document id is required')
  })

  it('rejects every write path in read-only mode without touching Source', async () => {
    const f = await fixture({ writeEnabled: false })
    await f.begin()
    await expect(f.exec({ action: 'create', title: 'T', content: 'C' })).rejects.toThrow('read-only')
    await expect(f.exec({ action: 'update', id: 'd1', content: 'C' })).rejects.toThrow('read-only')
    await expect(f.exec({ action: 'archive', id: 'd1' })).rejects.toThrow('read-only')
    expect((await f.documents.read<{ activeCount: number }>('snapshot', null)).activeCount).toBe(0)
    expect(f.delegateSpy).not.toHaveBeenCalled()
  })

  it('rejects unpinned tool calls when View channel is required (create/update) and never falls back to an LLM writer', async () => {
    const f = await fixture()
    await expect(f.exec({ action: 'create', title: 'T', content: 'C' })).rejects.toThrow()
    expect(f.delegateSpy).not.toHaveBeenCalled()
  })
})

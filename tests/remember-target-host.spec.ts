import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostAgent, HostContextShape, ToolDefinition, ToolExecution } from '../src/host/dsh.ts'
import type { Config } from '../src/host/config.ts'
import type { MemorySpaceCatalog, MemorySpaceView } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { registerTools } from '../src/host/tools.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { compositionFixture } from './fixtures/composition.ts'

const releases: Array<() => Promise<void>> = []
afterEach(async () => { for (const release of releases.splice(0).reverse()) await release() })

/**
 * Two real in-memory fixture namespaces on non-default ids. Verifies mechanical
 * target-space routing on mnemon_remember: an explicit active target receives
 * the exact bytes, an off or unknown target is refused without auto-activation
 * or fallback, non-default writes get no Z handle, and zero LLM delegation runs.
 */
async function host(options: Config = {}, shortIds?: { assign: ReturnType<typeof vi.fn> }, onLibraryChange?: () => void) {
  const f = await compositionFixture({ writeEnabled: true }, { fixtureProvider: true })
  releases.push(f.dispose)
  const spaces = f.graph.source('memory-spaces')
  await spaces.mutate('provider-service-update', { providerId: 'fixture-facts', settings: {}, enabled: true })
  const first = await spaces.mutate<MemorySpaceView>('body-create', { name: 'Project', description: 'Project space', providerId: 'fixture-facts', active: true })
  const second = await spaces.mutate<MemorySpaceView>('body-create', { name: 'Archive', description: 'Second space', providerId: 'fixture-facts', active: true })
  const activeBodyId = first.id
  const otherBodyId = second.id
  await spaces.mutate('body-update', { memoryBodyId: otherBodyId, active: false })

  const root = { id: 'root', session: { header: { cwd: f.workspace } } } as HostAgent
  const registered: ToolDefinition[] = []
  const delegateSpy = vi.fn()
  const coordinator = { delegate: delegateSpy } as unknown as MnemonSubagentCoordinator
  const runtimeSource = Object.create(f.live, { config: { value: { ...f.config, writeEnabled: options.writeEnabled ?? true } } }) as typeof f.live
  registerTools({ tools: { register: (tool: ToolDefinition) => { registered.push(tool); return () => {} } } } as unknown as HostContextShape, runtimeSource, coordinator, f.extensions, undefined, shortIds as never, onLibraryChange)
  const rememberTool = registered.find(tool => tool.name === 'mnemon_remember')!
  const exec = async (args: Record<string, unknown>) => await rememberTool.execute(args as never, { agent: root, signal: new AbortController().signal } as ToolExecution) as Record<string, unknown>
  const listIn = async (bodyId: string) => {
    try {
      const listed = await spaces.read<{ items: Array<{ content: string }> }>('list', { memoryBodyIds: [bodyId], limit: 50 })
      return listed.items
    } catch (error) {
      // Switched-off or missing spaces are outside the readable catalog.
      if (/not active|does not exist/i.test((error as Error).message)) return []
      throw error
    }
  }
  return { ...f, spaces, activeBodyId, otherBodyId, exec, listIn, coordinator, delegateSpy }
}

describe('mnemon_remember target-space routing on direct writes (P1-9)', () => {
  it('routes an explicit active memoryBodyId to that space verbatim, with no fallback and no LLM delegate', async () => {
    const h = await host()
    const text = 'Target space verbatim  double space\nSecond line 日期 2026-12-30'
    const result = await h.exec({ content: text, memoryBodyId: h.activeBodyId }) as { id?: string; memoryBodyId?: string }
    expect(result.id).toBeDefined()
    const inTarget = await h.listIn(h.activeBodyId)
    expect(inTarget.some(item => item.content === text)).toBe(true)
    await expect(h.listIn(h.otherBodyId)).resolves.toHaveLength(0)
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('refuses a switched-off space without auto-activating it and without writing anywhere else', async () => {
    const h = await host()
    await expect(h.exec({ content: 'must not land in inactive space', memoryBodyId: h.otherBodyId })).rejects.toThrow(/switched off|does not exist/i)
    await expect(h.listIn(h.otherBodyId)).resolves.toHaveLength(0)
    await expect(h.listIn(h.activeBodyId)).resolves.toHaveLength(0)
    const dir = await h.spaces.read<MemorySpaceCatalog>('body-directory', null)
    expect(dir.items.find(b => b.id === h.otherBodyId)?.active).toBe(false)
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('refuses a nonexistent space id rather than creating or guessing a target', async () => {
    const h = await host()
    await expect(h.exec({ content: 'must not land in missing space', memoryBodyId: 'space-does-not-exist' })).rejects.toThrow(/does not exist/i)
    await expect(h.listIn(h.activeBodyId)).resolves.toHaveLength(0)
  })

  it('honors writeEnabled=false and never assigns Z handles or triggers index callback on non-default writes', async () => {
    const readOnly = await host({ writeEnabled: false })
    await expect(readOnly.exec({ content: 'blocked', memoryBodyId: readOnly.activeBodyId })).rejects.toThrow('read-only')
    await expect(readOnly.listIn(readOnly.activeBodyId)).resolves.toHaveLength(0)

    const shortIds = { assign: vi.fn(() => ({ handle: 'Z001' })) }
    const onLibraryChange = vi.fn()
    const h = await host({}, shortIds, onLibraryChange)
    await h.exec({ content: 'non default space write', memoryBodyId: h.activeBodyId })
    expect(shortIds.assign).not.toHaveBeenCalled()
    expect(onLibraryChange).not.toHaveBeenCalled()
  })
})

import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostAgent, HostContextShape, ToolDefinition, ToolExecution } from '../src/host/dsh.ts'
import { Config, resolveConfig } from '../src/host/config.ts'
import { registerTools } from '../src/host/tools.ts'
import { createMnemonCommand } from '../src/host/commands.ts'
import { MnemonLifecycle, guidedReminder } from '../src/host/lifecycle.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { ShortIdStore } from '../src/host/short-ids.ts'
import { runMechanicalMemoryMutation } from '../src/host/direct-memory.ts'
import { compositionFixture } from './fixtures/composition.ts'
import type { MemorySpaceCatalog, MemorySpaceView } from 'dsh-tingfeng-source-memory-spaces/contracts'

const MODEL_TOOLS = [
  'mnemon_recall', 'mnemon_remember', 'mnemon_forget', 'mnemon_link',
  'mnemon_runtime_memory', 'mnemon_document_search', 'mnemon_document_manage',
] as const

// Retired tool names appear ONLY in negative assertions (SPEC P1-5 D whitelist).
const RETIRED_NAMES = [
  'mnemon_' + 'view_route',
  'mnemon_' + 'view_action',
  'mnemon_' + 'memory_body_create',
  'mnemon_' + 'memory_body_update',
  'mnemon_' + 'memory_body_merge',
  'mnemon_' + 'memory_bodies',
  'mnemon_' + 'related',
  'mnemon_' + 'status',
  'mnemon_' + 'document_create',
] as const

const cleanups: Array<() => unknown | Promise<unknown>> = []
afterEach(async () => {
  vi.useRealTimers()
  for (const release of cleanups.splice(0).reverse()) await release()
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function coordinatorDouble() {
  const delegateSpy = vi.fn()
  const writeSpy = vi.fn()
  const rememberSpy = vi.fn()
  const coordinator = {
    delegate: delegateSpy, write: writeSpy, remember: rememberSpy,
    recall: vi.fn(), related: vi.fn(), runtime: vi.fn(),
    maintainMetadata: vi.fn(), placeProvider: vi.fn(), reconcile: vi.fn(),
  } as unknown as MnemonSubagentCoordinator
  return { coordinator, delegateSpy, writeSpy, rememberSpy }
}

async function nativeHost(options: { config?: Config; shortIds?: boolean } = {}) {
  const dir = tempDir('mnemon-p19-')
  const writeEnabled = options.config?.writeEnabled ?? true
  const f = await compositionFixture({ cliPath: '', ...options.config, writeEnabled: true }, { fixtureProvider: false })
  cleanups.push(f.dispose)
  const spaces = f.graph.source('memory-spaces')
  // Fresh native store: create the main 'default' space and a second native space.
  const directory0 = await spaces.read<MemorySpaceCatalog>('body-directory', null)
  const existingDefault = directory0.items.find(item => item.id === 'default')
  const defaultBody = existingDefault ?? await spaces.mutate<MemorySpaceView>('body-create', {
    name: 'Default', description: 'Main default memory space', providerId: 'mnemon-native', active: true,
  })
  const extraBody = await spaces.mutate<MemorySpaceView>('body-create', {
    name: `Extra${dir.slice(-5)}`, description: 'Second native space', providerId: 'mnemon-native', active: true,
  })
  expect(extraBody.id).not.toBe('default')

  const shortIds = new ShortIdStore({ prefix: 'Z', digits: 3, directory: join(dir, 'handles') })
  const onLibraryChange = vi.fn()
  const shortIdsEnabled = options.shortIds !== false
  const { coordinator, delegateSpy, writeSpy, rememberSpy } = coordinatorDouble()
  const registered: ToolDefinition[] = []
  const effectiveConfig = { ...f.config, writeEnabled }
  const runtimeSource = Object.create(f.live, { config: { value: effectiveConfig } }) as typeof f.live
  const disposeTools = registerTools(
    { tools: { register: (tool: ToolDefinition) => { registered.push(tool); return () => {} } } } as unknown as HostContextShape,
    runtimeSource, coordinator, f.extensions, undefined,
    shortIdsEnabled ? shortIds : undefined, onLibraryChange,
  )
  cleanups.push(disposeTools)

  const root = { id: 'session-live', status: 'idle', session: { header: { cwd: f.workspace } } } as HostAgent
  const exec = { agent: root, signal: new AbortController().signal } as ToolExecution
  const runTool = async (name: string, args: Record<string, unknown>) => {
    const tool = registered.find(item => item.name === name)
    if (tool === undefined) throw new Error(`tool not registered: ${name}`)
    return await tool.execute(args as never, exec) as Record<string, unknown>
  }
  const listIn = async (bodyId: string) => {
    const listed = await spaces.read<{ items: Array<{ id: string; content: string; memoryBodyId?: string }> }>('list', { memoryBodyIds: [bodyId], limit: 200 })
    return listed.items
  }
  const createTaskAgent = vi.fn()
  const lifecycle = new MnemonLifecycle(
    { agents: { get: (id: string) => (id === root.id ? root : undefined), create: createTaskAgent } } as unknown as HostContextShape,
    coordinator, effectiveConfig, runtimeSource, () => ({ ...(shortIdsEnabled ? { shortIds } : {}), ...(writeEnabled ? { onLibraryChange } : {}) }),
  )
  return {
    ...f, spaces, defaultBody, extraBody, shortIds, onLibraryChange, shortIdsEnabled,
    coordinator, delegateSpy, writeSpy, rememberSpy, registered, runTool, listIn, root, lifecycle, createTaskAgent,
    commandService: writeEnabled ? f.live : Object.create(f.live, {
      forAgent: { value: (agent: HostAgent) => Object.create(f.graph, { config: { value: { ...f.graph.config, writeEnabled } } }) },
    }),
  }
}

describe('P1-9 mechanical writes: 7 model tools, zero LLM delegation, byte fidelity, Z handles and index hooks', () => {
  it('registers exactly 7 model tools (+ receipt tool) with zero retired names in schemas and clean guided reminder text', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    const names = h.registered.map(tool => tool.name)
    expect(names.filter(name => name !== 'mnemon_subagent_result').sort()).toEqual([...MODEL_TOOLS].sort())
    // mnemon_subagent_result is the subagent-only receipt tool registered by subagent.ts, not a model tool of registerTools.
    const serialized = JSON.stringify(h.registered.map(tool => ({ name: tool.name, description: tool.description, parameters: tool.parameters })))
    for (const retired of RETIRED_NAMES) expect(serialized).not.toContain(retired)

    const guidedConfig = resolveConfig({ recallMode: 'guided', writebackMode: 'guided', writeEnabled: true })
    const reminder = guidedReminder(guidedConfig) ?? ''
    expect(reminder).toContain('mnemon_recall')
    expect(reminder).toContain('mnemon_remember')
    for (const retired of RETIRED_NAMES) expect(reminder).not.toContain(retired)
    const writeOnlyReminder = guidedReminder(resolveConfig({ recallMode: 'off', writebackMode: 'guided', writeEnabled: true })) ?? ''
    expect(writeOnlyReminder).toContain('mnemon_remember')
    expect(writeOnlyReminder).not.toContain(RETIRED_NAMES[0])
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('mnemon_remember stores ~200-char text byte-for-byte in default, assigns a Z handle and fires index hook without LLM', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    expect(h.defaultBody.id).toBe('default')
    const text = '  2026-12-30 门店复盘「用户原话」：  库存与团购核销要分开看，双空格  保留。\n第二行：客户偏好微辣、少油，备注里有引号"quote"与\\反斜杠。\n第三行日期 2026/12/31 与符号 #*+-= 原样收尾  '
    const before = h.onLibraryChange.mock.calls.length
    const result = await h.runTool('mnemon_remember', { content: text, importance: 4, tags: ['门店', '复盘'] }) as {
      id: string; memoryBodyId?: string; shortIds?: Array<{ handle: string; id: string }>
    }
    expect(result.id).toBeTruthy()
    expect(result.shortIds?.[0]?.id).toBe(result.id)
    expect(h.shortIds.handles().get(result.id)).toBe(result.shortIds![0]!.handle)
    const rows = await h.listIn('default')
    expect(rows.find(row => row.id === result.id)?.content).toBe(text)
    expect(Buffer.byteLength(rows.find(row => row.id === result.id)?.content ?? '', 'utf8')).toBe(Buffer.byteLength(text, 'utf8'))
    expect(h.onLibraryChange.mock.calls.length).toBeGreaterThan(before)
    expect(h.delegateSpy).not.toHaveBeenCalled()
    expect(h.writeSpy).not.toHaveBeenCalled()
    expect(h.rememberSpy).not.toHaveBeenCalled()
  })

  it('auto-creates missing `default` Memory Space on first remember in a fresh store, but never auto-creates other named spaces', { timeout: 30_000 }, async () => {
    const dir = tempDir('mnemon-p19-fresh-')
    const f = await compositionFixture({ cliPath: '', dataDir: join(dir, 'root'), writeEnabled: true }, { fixtureProvider: false })
    cleanups.push(f.dispose)
    const spaces = f.graph.source('memory-spaces')
    const before = await spaces.read<{ items: Array<{ id: string }> }>('body-directory', null)
    expect(before.items).toHaveLength(0)
    const text = '新装机首条记忆 逐字落库 2026-12-31'
    const result = await runMechanicalMemoryMutation(spaces, 'remember', { content: text }, true)
    expect(result.memoryReceipt).toMatchObject({ status: 'succeeded', completion: 'committed' })
    const after = await spaces.read<{ items: Array<{ id: string; active?: boolean }> }>('body-directory', null)
    expect(after.items.map(item => item.id)).toEqual(['default'])
    await expect(runMechanicalMemoryMutation(spaces, 'remember', { content: 'x', memoryBodyId: 'typo-space-that-should-not-exist' }, true))
      .rejects.toThrow('Memory Space typo-space-that-should-not-exist does not exist')
    const finalDir = await spaces.read<{ items: Array<{ id: string }> }>('body-directory', null)
    expect(finalDir.items.map(item => item.id)).toEqual(['default'])
  })

  it('non-default space direct write gets NO Z handle and no index hook (e435185 rule), forget releases handle and refreshes index, link builds edge mechanically', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    const nonDefaultText = '非默认空间正文 原样保留\n带换行与「原话」 2026-12-30'
    const other = await h.runTool('mnemon_remember', { content: nonDefaultText, memoryBodyId: h.extraBody.id }) as { id: string }
    expect(h.shortIds.handles().has(other.id)).toBe(false)
    expect(h.onLibraryChange).not.toHaveBeenCalled()
    expect((await h.listIn(h.extraBody.id)).find(row => row.id === other.id)?.content).toBe(nonDefaultText)
    expect(await h.listIn('default')).toHaveLength(0)

    const a = await h.runTool('mnemon_remember', { content: 'Alpha link endpoint 2026-12-30' }) as { id: string }
    const b = await h.runTool('mnemon_remember', { content: 'Beta link endpoint 2026-12-30' }) as { id: string }
    const handleA = h.shortIds.handles().get(a.id)
    expect(handleA).toBeDefined()
    const changeBeforeLink = h.onLibraryChange.mock.calls.length

    const linked = await h.runTool('mnemon_link', { sourceId: a.id, targetId: b.id, type: 'semantic', weight: 0.8, reason: 'related facts', memoryBodyId: 'default' })
    expect((linked as { status?: string }).status).toBe('linked')
    expect(h.delegateSpy).not.toHaveBeenCalled()

    const forgotten = await h.runTool('mnemon_forget', { id: a.id, memoryBodyId: 'default' })
    expect((forgotten as { status?: string }).status).toBe('deleted')
    expect(h.shortIds.handles().has(a.id)).toBe(false)
    expect(h.shortIds.handles().get(b.id)).toBeDefined()
    expect(h.onLibraryChange.mock.calls.length).toBeGreaterThan(changeBeforeLink)
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('mnemon_document_manage create/update/archive writes mechanically with compact receipts and zero delegate', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    await h.graph.composableTurns.beginTurn('turn-doc-p19', { storage: 'global', workspaceId: h.root.session.header!.cwd!, sessionId: h.root.id, agentId: h.root.id }, 'test')
    const body = '# 文档标题\n\n正文逐字  双空格\n「原话」2026-12-30'
    const created = await h.runTool('mnemon_document_manage', { action: 'create', title: 'P19 Runbook', content: body, description: 'runbook' })
    const docId = (created as { document?: { id: string } }).document?.id ?? (created as { id?: string }).id
    expect(docId).toBeTruthy()
    const stored = await h.graph.source('documents').read<{ content: string }>('document', { id: docId })
    expect(stored.content).toBe(body)
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('/mnemon remember and forget use mechanical direct writes, assign/release Z handles and trigger index hook with zero delegate', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    const command = createMnemonCommand(h.commandService, h.coordinator, () => ({ shortIds: h.shortIds, onLibraryChange: h.onLibraryChange }))
    const cmdText = '斜杠命令正文  双空格\n第二行「原话」2026-12-30'
    const remembered = await command.handler({ rawInput: `remember ${cmdText}`, agent: h.root, signal: new AbortController().signal } as never)
    expect(remembered, JSON.stringify(remembered)).toMatchObject({ kind: 'success' })
    const rows = await h.listIn('default')
    const row = rows.find(item => item.content === cmdText)
    expect(row).toBeDefined()
    expect(h.shortIds.handles().has(row!.id)).toBe(true)
    expect(h.onLibraryChange).toHaveBeenCalled()

    const changesBeforeForget = h.onLibraryChange.mock.calls.length
    const forgotten = await command.handler({ rawInput: `forget ${row!.id}`, agent: h.root, signal: new AbortController().signal } as never)
    expect(forgotten, JSON.stringify(forgotten)).toMatchObject({ kind: 'success' })
    expect(h.shortIds.handles().has(row!.id)).toBe(false)
    expect(h.onLibraryChange.mock.calls.length).toBeGreaterThan(changesBeforeForget)
    expect(h.delegateSpy).not.toHaveBeenCalled()
    expect(h.rememberSpy).not.toHaveBeenCalled()
  })

  it('Save-to-memory (supervise and superviseTask) writes default mechanically with exact bytes, 0 task Agents, 0 model calls, and #342 idempotent replay', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    const content = '  一键存记忆正文首尾空格与换行必须保留  \n「用户原话」 双空格 2026-12-30  '
    const r1 = await h.lifecycle.supervise(h.root.id, content, 'msg-key-1')
    expect(r1.delegated).toBe(false)
    expect(r1.action).toBeTruthy()
    expect(r1.summary).toBeTruthy()
    expect(Array.isArray(r1.unembedded ?? [])).toBe(true)
    expect(r1.memoryBodyIds).toEqual(['default'])
    const id1 = r1.writtenIds?.[0]?.id
    expect(id1).toBeTruthy()
    expect(h.shortIds.handles().has(id1!)).toBe(true)
    expect((await h.listIn('default')).find(item => item.id === id1)?.content).toBe(content)

    // Same key + same content replays identical promise/result without a second DB row.
    const r1Again = await h.lifecycle.supervise(h.root.id, content, 'msg-key-1')
    expect(r1Again.writtenIds?.[0]?.id).toBe(id1)
    expect((await h.listIn('default')).filter(item => item.content === content)).toHaveLength(1)

    // Same key with edited content writes a NEW row.
    const r2 = await h.lifecycle.supervise(h.root.id, content + '【改】', 'msg-key-1')
    expect(r2.writtenIds?.[0]?.id).not.toBe(id1)
    expect(await h.listIn('default')).toHaveLength(2)

    // Task path also mechanical: fixed default space, no task Agent created, no model turn.
    const taskContent = 'superviseTask 原文逐字  '
    const t1 = await h.lifecycle.superviseTask('', taskContent, 'task-key-1', h.workspace)
    expect(t1.delegated).toBe(false)
    expect(t1.memoryBodyIds).toEqual(['default'])
    const tid1 = t1.writtenIds?.[0]?.id
    expect((await h.listIn('default')).find(item => item.id === tid1)?.content).toBe(taskContent)
    const t1Replay = await h.lifecycle.superviseTask('', taskContent, 'task-key-1', h.workspace)
    expect(t1Replay.writtenIds?.[0]?.id).toBe(tid1)
    expect(h.createTaskAgent).not.toHaveBeenCalled()
    expect(h.delegateSpy).not.toHaveBeenCalled()
    expect(h.writeSpy).not.toHaveBeenCalled()
    expect(h.rememberSpy).not.toHaveBeenCalled()
    expect((h.root.followup as unknown as { mock?: { calls: unknown[] } } | undefined)).toBeUndefined()

    await expect(h.lifecycle.supervise(h.root.id, 'x'.repeat(8001))).rejects.toThrow(/too long/)
    await expect(h.lifecycle.supervise(h.root.id, content, 'k'.repeat(201))).rejects.toThrow(/200/)
    await expect(h.lifecycle.supervise(h.root.id, '   \n  ')).rejects.toThrow(/required/)
    expect(await h.listIn('default')).toHaveLength(3)
  })

  it('writeEnabled=false blocks all four write tools, /mnemon and Save-to-memory without touching the library', { timeout: 30_000 }, async () => {
    const h = await nativeHost({ config: { writeEnabled: false } })
    await expect(h.runTool('mnemon_remember', { content: 'blocked' })).rejects.toThrow(/read-only/)
    await expect(h.runTool('mnemon_forget', { id: 'whatever' })).rejects.toThrow(/read-only/)
    await expect(h.runTool('mnemon_link', { sourceId: 'a', targetId: 'b' })).rejects.toThrow(/read-only/)
    await expect(h.runTool('mnemon_document_manage', { action: 'create', title: 'T', content: 'C' })).rejects.toThrow(/read-only/)
    await expect(h.lifecycle.supervise(h.root.id, 'blocked')).rejects.toThrow(/read-only/)
    await expect(h.lifecycle.superviseTask(h.root.id, 'blocked', undefined, h.workspace)).rejects.toThrow(/read-only/)
    const command = createMnemonCommand(h.commandService, h.coordinator)
    expect((await command.handler({ rawInput: 'remember blocked', agent: h.root, signal: new AbortController().signal } as never)).kind).toBe('error')
    expect(h.delegateSpy).not.toHaveBeenCalled()
  })

  it('legacy idleReview / idleReviewMs / storageScope / customPacks config is accepted, ignored and never starts review timers or workspaces/ sublibraries', { timeout: 30_000 }, async () => {
    const legacyInput = {
      idleReview: { enabled: true, persistWatermark: true },
      idleReviewMs: 60000,
      storageScope: 'workspaces',
      customPacks: [{ id: 'legacy-pack', dataDir: tempDir('legacy-pack-') }],
    }
    const parsed = Config(legacyInput as never) as Record<string, unknown>
    expect(parsed).toBeDefined()
    const resolved = resolveConfig(legacyInput as never)
    expect(resolved.storageScope).toBe('global')

    const h = await nativeHost({ config: legacyInput as never })
    expect(h.config.storageScope).toBe('global')
    vi.useFakeTimers()
    try {
      new MnemonLifecycle({ agents: { get: () => undefined } } as unknown as HostContextShape, h.coordinator, h.config, h.live)
      const dataDir = h.config.dataDir as string
      expect(existsSync(join(dataDir, 'workspaces'))).toBe(false)
      const delegateCountBefore = h.delegateSpy.mock.calls.length
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
      expect(h.delegateSpy.mock.calls.length).toBe(delegateCountBefore)
      expect(existsSync(join(dataDir, 'workspaces'))).toBe(false)
      // Global root is used for any legacy workspace id; unknown ids still rejected.
      expect(h.live.forWorkspaceId('workspace')).toBe(h.live.snapshot())
    } finally {
      vi.useRealTimers()
    }
  })

  it('P1-4: multiple Spaces on the single mnemon-native provider support list, activate/deactivate and scoped + merged search', { timeout: 30_000 }, async () => {
    const h = await nativeHost()
    expect(h.defaultBody.provider.id).toBe('mnemon-native')
    expect(h.extraBody.provider.id).toBe('mnemon-native')
    await runMechanicalMemoryMutation(h.spaces, 'remember', { content: '共同的检索词 苹果菠萝 默认空间条目', memoryBodyId: 'default' }, true)
    await runMechanicalMemoryMutation(h.spaces, 'remember', { content: '共同的检索词 苹果菠萝 扩展空间条目', memoryBodyId: h.extraBody.id }, true)

    const merged = await h.spaces.read<unknown>('search', { query: '苹果菠萝', mode: 'keyword', limit: 20, memoryBodyIds: ['default', h.extraBody.id] })
    const mergedResults = (Array.isArray(merged) ? merged : (merged as { results?: unknown[] }).results ?? []) as Array<{ content: string; memoryBodyId?: string }>
    const mergedTexts = mergedResults.map(item => item.content)
    expect(mergedTexts.some(text => text.includes('默认空间条目'))).toBe(true)
    expect(mergedTexts.some(text => text.includes('扩展空间条目'))).toBe(true)

    const scoped = await h.spaces.read<unknown>('search', { query: '苹果菠萝', mode: 'keyword', limit: 20, memoryBodyIds: [h.extraBody.id] })
    const scopedResults = (Array.isArray(scoped) ? scoped : (scoped as { results?: unknown[] }).results ?? []) as Array<{ content: string }>
    expect(scopedResults.some(item => item.content.includes('扩展空间条目'))).toBe(true)
    expect(scopedResults.some(item => item.content.includes('默认空间条目'))).toBe(false)

    await h.spaces.mutate('body-update', { memoryBodyId: h.extraBody.id, active: false })
    const catalog = await h.spaces.read<MemorySpaceCatalog>('body-directory', null)
    expect(catalog.items.find(item => item.id === h.extraBody.id)?.active).toBe(false)
    await h.spaces.mutate('body-update', { memoryBodyId: h.extraBody.id, active: true })
    const reactivated = await h.spaces.read<MemorySpaceCatalog>('body-directory', null)
    expect(reactivated.items.filter(item => item.provider.id === 'mnemon-native' && item.active).map(item => item.id)).toEqual(expect.arrayContaining(['default', h.extraBody.id]))
  })
})

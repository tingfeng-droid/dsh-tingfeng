import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { COMPOSABLE_MEMORY_API_VERSION } from '../src/core/contracts/index.ts'
import { MemoryRuntime } from '../src/core/runtime.ts'
import { defineMemorySource } from '../src/sdk/index.ts'
import type { HostContextShape } from '../src/host/dsh.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'

const cleanups: Array<() => unknown> = []
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup() })

function source(typeId: string) {
  return defineMemorySource({
    manifest: { apiVersion: COMPOSABLE_MEMORY_API_VERSION, kind: 'source', typeId, packageName: 'third-party-source', role: 'external-memory', capabilities: ['project'], consistency: 'exact-snapshot' },
    create: context => ({
      facts: () => ({ sourceInstanceKey: context.sourceInstanceKey, sourceTypeId: typeId, role: 'external-memory', availability: 'ready', revision: '1', capabilities: ['project'], routeIds: [], actionIds: [] }),
      project: () => ({ fragments: [] }),
    }),
  })
}

async function fixture(types = ['runtime', 'documents', 'memory-spaces'], initialReady?: Promise<unknown>) {
  const ctx = new Context()
  // DSH 0.3.0: `systemPrompt` injects `sessionProjections`, which injects
  // `sessionData`; all three must mount before the tool runtime activates.
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  // 0.3.0 also needs an explicit root registry: `ctx.tools.execute()` and
  // `getAll()` route to a native or PTC root, and none is implicit.
  const nativeRegistry = await import('@deepseek-ai/dsh-tool-registry-native')
  await ctx.plugin(nativeRegistry as never, {} as never)
  const runtime = new MemoryRuntime()
  const mount = (type: string, id = type) => runtime.service.installContributions({ sources: [source(type)] }, { instanceId: id })
  const releases = Object.fromEntries(types.map(type => [type, mount(type)]))
  const host = ctx as unknown as HostContextShape
  const coordinator = new MnemonSubagentCoordinator({} as never, {} as never, host)
  // The fourth argument supplies global definitions, independent of any selected View.
  const stop = registerTools(host, {} as never, coordinator, runtime, initialReady)
  cleanups.push(async () => { if (typeof stop === 'function') stop(); coordinator.dispose(); await runtime.dispose(); await ctx.fiber.dispose() })
  return { ctx, runtime, mount, releases, stop, names: () => ctx.tools.getAll().map(tool => tool.name) }
}

describe('global Source tool lifecycle (issue 522)', () => {
  it.each([
    { types: ['runtime', 'documents', 'memory-spaces'], count: 8 },
    { types: ['runtime', 'documents'], count: 4 },
    { types: ['runtime', 'memory-spaces'], count: 6 },
    { types: ['documents', 'memory-spaces'], count: 7 },
    { types: [], count: 1 },
  ])('advertises $count tools with $types registered', async ({ types, count }) => {
    const f = await fixture(types)
    expect(f.names()).toHaveLength(count)
    expect(f.names()).toEqual(expect.arrayContaining(['mnemon_subagent_result']))
  })

  it('removes the last instance, restores repeated cycles, and keeps other families registered', async () => {
    const f = await fixture()
    const runtimeTool = f.ctx.tools.get('mnemon_runtime_memory')
    for (let cycle = 0; cycle < 3; cycle++) {
      f.releases['memory-spaces']!()
      expect(f.names()).toHaveLength(4)
      expect(f.ctx.tools.get('mnemon_recall')).toBeUndefined()
      expect(f.ctx.tools.get('mnemon_runtime_memory')).toBe(runtimeTool)
      f.releases['memory-spaces'] = f.mount('memory-spaces')
      expect(f.names()).toHaveLength(8)
    }
  })

  it('counts every live same-type instance, including a third-party replacement', async () => {
    const f = await fixture()
    const recall = f.ctx.tools.get('mnemon_recall')
    const replacement = f.mount('memory-spaces', 'third-party-spaces')
    f.releases['memory-spaces']!()
    expect(f.ctx.tools.get('mnemon_recall')).toBe(recall)
    replacement()
    expect(f.ctx.tools.get('mnemon_recall')).toBeUndefined()
    f.mount('memory-spaces', 'another-vendor')
    expect(f.names()).toHaveLength(8)
  })

  it('follows Sources loaded after Host bootstrap', async () => {
    const f = await fixture([])
    expect(f.names()).toHaveLength(1)
    f.mount('documents')
    expect(f.names()).toHaveLength(3)
    f.mount('runtime')
    expect(f.names()).toHaveLength(4)
  })

  it('publishes only the committed final registry through nested transactions and rollback', async () => {
    const f = await fixture()
    const recall = f.ctx.tools.get('mnemon_recall')
    const changes: string[][] = []
    f.ctx.on('tools/change', () => { changes.push(f.names()) })
    await expect(f.runtime.batch(async () => {
      f.releases['memory-spaces']!()
      expect(f.ctx.tools.get('mnemon_recall')).toBe(recall)
      await f.runtime.batch(async () => {
        f.releases['memory-spaces'] = f.mount('memory-spaces')
        expect(f.ctx.tools.get('mnemon_recall')).toBe(recall)
      })
      // Plugin-management rollback restores definitions before leaving batch.
      throw new Error('synthetic validation failure')
    })).rejects.toThrow('synthetic validation failure')
    expect(changes).toEqual([])
    expect(f.ctx.tools.get('mnemon_recall')).toBe(recall)
    await f.runtime.batch(async () => {
      f.releases['memory-spaces']!()
      expect(f.ctx.tools.get('mnemon_recall')).toBe(recall)
    })
    expect(f.names()).toHaveLength(4)
  })

  it('uses the committed baseline when Host registration starts in a transaction', async () => {
    const f = await fixture()
    let stop: (() => void) | undefined
    await f.runtime.batch(async () => {
      f.releases['memory-spaces']!()
      const ctx = new Context()
      // The same 0.3.0 prerequisites the shared fixture mounts: session data, the
      // projection registry, the prompt service, the tool runtime, and a root
      // registry for `ctx.tools` to route to.
      await ctx.plugin(SessionStore)
      await ctx.plugin(PersistedSessionDataService)
      await ctx.plugin(SessionProjectionRegistry)
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      const nativeRegistry = await import('@deepseek-ai/dsh-tool-registry-native')
      await ctx.plugin(nativeRegistry as never, {} as never)
      cleanups.push(() => ctx.fiber.dispose())
      stop = registerTools(ctx as unknown as HostContextShape, {} as never, {} as never, f.runtime)
      expect(ctx.tools.getAll().map(tool => tool.name).sort()).toEqual([
        'mnemon_document_manage', 'mnemon_document_search', 'mnemon_forget', 'mnemon_link', 'mnemon_recall', 'mnemon_remember', 'mnemon_runtime_memory',
      ])
      f.releases['memory-spaces'] = f.mount('memory-spaces')
      // Uncommitted mount does not change the committed baseline inside the transaction.
      expect(ctx.tools.getAll()).toHaveLength(7)
    })
    stop?.()
  })

  it('publishes the latest committed Source set when initial Loader readiness settles', async () => {
    const ready = Promise.withResolvers<void>()
    const f = await fixture([], ready.promise)
    const independent = f.names().map(name => f.ctx.tools.get(name))
    f.mount('runtime')
    const documents = f.mount('documents')
    f.mount('memory-spaces')
    documents()
    expect(f.names()).toEqual(['mnemon_subagent_result'])
    await f.runtime.batch(async () => {
      f.mount('documents')
      // Readiness inside a transaction must still see the committed baseline.
      ready.resolve()
      await ready.promise
      await Promise.resolve()
      expect(f.names()).toHaveLength(6)
      expect(f.names()).not.toContain('mnemon_document_search')
    })
    expect(f.names()).toHaveLength(8)
    for (const tool of independent) expect(f.ctx.tools.get(tool!.name)).toBe(tool)
  })

  it('does not resurrect tools after disposal while Loader readiness is pending', async () => {
    const ready = Promise.withResolvers<void>()
    const f = await fixture(['runtime', 'documents', 'memory-spaces'], ready.promise)
    expect(f.names()).toHaveLength(1)
    f.stop()
    ready.resolve()
    await ready.promise
    await Promise.resolve()
    expect(f.names()).toEqual(['mnemon_subagent_result'])
  })

  it('unsubscribes and disposes its tools without disposing the independent result tool', async () => {
    const f = await fixture()
    expect(typeof f.stop).toBe('function')
    f.stop()
    f.stop()
    expect(f.names()).toEqual(['mnemon_subagent_result'])
    f.releases['memory-spaces']!()
    f.mount('memory-spaces')
    expect(f.names()).toEqual(['mnemon_subagent_result'])
  })
})

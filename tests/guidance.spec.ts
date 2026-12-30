import { describe, expect, it, vi } from 'vitest'
import { renderContextSnapshot } from '@deepseek-ai/dsh-system-prompt'
import type { HostContextShape } from '../src/host/dsh.ts'
import { applyMemoryViewGuidance, withoutMemoryViewContext, registerGuidance, RUNTIME_MEMORY_CONTEXT_NAME } from '../src/host/guidance.ts'
import type { ComposableMemoryView } from '../src/core/contracts/index.ts'

describe('Source-neutral View guidance', () => {
  it('uses pinned Strategy instructions and removes stale default instructions on a Strategy switch', () => {
    // DSH 0.3.0's `AssembledSection` requires `order`; sections this module adds
    // carry the routing slot's 150 and existing entries keep their own order.
    const assembly = {
      sections: [{ name: 'host', order: 0, text: 'Host protocol' }, { name: 'mnemon:routing', order: 150, text: 'stale routing' },
        { name: 'mnemon:strategy', order: 150, text: 'stale strategy' }, { name: 'mnemon:runtime-memory-protocol', order: 150, text: 'stale legacy' }],
      contexts: [{ name: RUNTIME_MEMORY_CONTEXT_NAME, text: 'stale context' }],
    }
    const selected = { guidance: { system: 'Trusted instruction {{model}}', routing: 'Selected routing' } } as ComposableMemoryView
    const result = applyMemoryViewGuidance(assembly, selected)
    expect(result.sections).toEqual([{ name: 'host', order: 0, text: 'Host protocol' },
      { name: 'mnemon:strategy', order: 150, text: 'Trusted instruction {{model}}' }, { name: 'mnemon:routing', order: 150, text: 'Selected routing' }])
    expect(result.contexts).toEqual([])
    expect(assembly.sections).toHaveLength(4)
    const custom = applyMemoryViewGuidance(result, {} as ComposableMemoryView, false)
    expect(custom.sections).toEqual([{ name: 'host', order: 0, text: 'Host protocol' }])
  })

  it('registers only View-based guidance and respects the existing preference', () => {
    const section = vi.fn()
    const prompted = { get: (name: string) => name === 'systemPrompt' ? { section } : undefined }
    const inject = vi.fn((_services: string[], callback: (ctx: unknown) => void) => callback(prompted))
    const ctx = { inject } as unknown as HostContextShape
    const preference = { routingGuidance: true }
    registerGuidance(ctx, preference)
    expect(inject).toHaveBeenCalledWith(['systemPrompt'], expect.any(Function))
    const render = section.mock.calls[0]![0].text
    expect(render()).toContain('mnemon_recall')
    expect(render()).toContain('mnemon_remember')
    expect(render()).toContain('a write exists only after its receipt')
    expect(render()).not.toContain('mnemon_' + 'view_route')
    expect(render()).not.toContain('mnemon_' + 'view_action')
    preference.routingGuidance = false
    expect(render()).toBe('')
  })

  it('keeps View snapshots out of shared context while leaving other contributors unchanged', () => {
    const other = { name: 'other-plugin', text: 'Stable context {{model}}.' }
    // DSH 0.3.0's PromptAssembly requires `systemUpdates` (each source's sections
    // become incremental `system/message` writes) and its `AssembledSection`
    // requires the canonical `order`, which 0.2.x kept out of the presentation.
    // Both are filled with neutral values: this spec reads sections, contexts
    // and variables only.
    const assembly = {
      sections: [{ name: 'host', order: 0, text: 'Host protocol' }],
      contexts: [{ name: RUNTIME_MEMORY_CONTEXT_NAME, text: 'Inherited stale View' }, other],
      tools: [], variables: { model: 'deepseek' }, systemUpdates: () => [],
    }
    const result = withoutMemoryViewContext(assembly)
    expect(result.sections).toBe(assembly.sections)
    expect(result.contexts).toEqual([other])
    expect(result.contexts[0]).toBe(other)
    expect(renderContextSnapshot(result)).toContain('Stable context deepseek.')
    expect(assembly.contexts).toHaveLength(2)
    expect(withoutMemoryViewContext({ contexts: [] })).toEqual({ contexts: [] })
  })
})

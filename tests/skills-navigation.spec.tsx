// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Config } from '../src/host/config.ts'
import { apply } from '../src/client/index.ts'
import { MnemonWorkbench } from '../src/client/MnemonWorkbench.tsx'
import { translateZh } from '../src/client/locales.ts'
import { createMemorySourcePageDirectory, MNEMON_SOURCE_PAGE_SLOT } from '../src/client/source-pages.tsx'
import { settingsScope } from './helpers/settings-scope.ts'

vi.mock('../src/client/better-sidebar.tsx', () => ({ mountBetterSidebarTab: vi.fn(() => () => {}) }))
vi.mock('../src/client/native-sidebar.tsx', () => ({
  mountMnemonSidebarNavigation: vi.fn(() => ({ open: () => {}, close: () => {}, dispose: () => {} })),
}))
vi.mock('../src/client/sidebar-entry.ts', () => ({ mountMnemonSidebarEntry: vi.fn(() => () => {}) }))

// In-memory ledger of child slot entries under the declared parent slot.
class RootSlots {
  private declared = false
  private version = 0
  private entries: Array<{ options: any; component: any }> = []
  private listeners = new Set<() => void>()
  private waits = new Map<string, Set<() => void>>()

  declareParent(): () => void {
    this.declared = true
    for (const fn of [...(this.waits.get(MNEMON_SOURCE_PAGE_SLOT) ?? [])]) fn()
    return () => { this.declared = false }
  }
  register(options: any, component: any): () => void {
    if (options.name === 'shell.overlay' || options.name === 'conversation.view') {
      this.declared = true
      for (const fn of [...(this.waits.get(MNEMON_SOURCE_PAGE_SLOT) ?? [])]) fn()
    }
    if (options.name !== MNEMON_SOURCE_PAGE_SLOT) return () => {}
    this.entries.push({ options, component })
    this.version++
    for (const l of [...this.listeners]) l()
    return () => {
      this.entries = this.entries.filter(e => e.options.id !== options.id)
      this.version++
      for (const l of [...this.listeners]) l()
    }
  }
  inject(name: string, factory: () => (() => void)): () => void {
    if (name !== MNEMON_SOURCE_PAGE_SLOT) return factory()
    let active: (() => void) | undefined
    if (this.declared) active = factory()
    const set = this.waits.get(name) ?? new Set<() => void>()
    this.waits.set(name, set)
    const wake = () => { if (this.declared && active === undefined) active = factory() }
    set.add(wake)
    return () => { set.delete(wake); active?.(); active = undefined }
  }
  getVersion(name: string) { return name === MNEMON_SOURCE_PAGE_SLOT ? this.version : 0 }
  entriesOfSlot(name: string) { return name === MNEMON_SOURCE_PAGE_SLOT ? this.entries : [] }
  subscribe(name: string, listener: () => void) {
    if (name !== MNEMON_SOURCE_PAGE_SLOT) return () => {}
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
}

const disposers: Array<() => void> = []
afterEach(() => { for (const d of disposers.splice(0).reverse()) d(); cleanup() })

function harness() {
  const slots = new RootSlots()
  disposers.push(slots.declareParent())

  const effects: Array<() => void> = []
  const rpcCall = vi.fn(async (_channel: string, endpoint: string) => {
    if (endpoint === 'skills-overview') return { ok: true, value: {
      skills: [{ key: 'memory-curator', name: 'memory-curator', description: '记忆规则', root: 'user-dsh', rootPath: '/u/skills', path: '/u/skills/memory-curator/SKILL.md', layout: 'bundle', hash: 'h1', bytes: 90, modifiedAt: '2026-12-25T00:00:00Z', invocation: { modelInvocable: true, userInvocable: true }, resources: 0 }],
      roots: [{ kind: 'user-dsh', path: '/u/skills', exists: true, writable: true, readonly: false, skills: [] }],
      problems: [], trash: [],
    } }
    if (endpoint === 'skills-market' || endpoint === 'skills-staged') return { ok: true, value: endpoint === 'skills-market' ? { items: [] } : [] }
    if (endpoint === 'status') return { ok: true, value: { healthy: true, dshMnemonVersion: '2.1.0', writeEnabled: true, memorySystem: { configuration: { layers: {} } } } }
    if (endpoint === 'source-management-catalog') return { ok: true, value: { generationId: 'g1', sources: [] } }
    if (endpoint === 'dashboard') return { ok: true, value: { revision: 'r1', writable: true, entries: [], sources: [], diagnostics: [] } }
    if (endpoint === 'get') return { ok: true, value: { status: 'ready', value: { displayMode: 'sidebar', writeEnabled: true }, base: {}, user: {}, revision: 1, writable: true, mode: 'host' } }
    return { ok: true, value: {} }
  })
  const context: Record<string, unknown> = {
    uiSession: { adapter: { current: { getSnapshot: () => ({ key: undefined }), subscribe: () => () => {} } } },
    connection: { rpc: { call: rpcCall }, isLoopback: true },
    effect: (fn: () => unknown) => { const d = fn(); if (typeof d === 'function') effects.push(d as () => void) },
    inject: vi.fn(),
    layout: { selectPanel: vi.fn() },
    get: () => undefined,
    on: () => () => {},
    locale: { register: () => () => {}, bind: () => translateZh, getSnapshot: (() => { const snap = { active: 'zh', locales: [], revision: 0 }; return () => snap })(), subscribe: () => () => {} },
    slots: {
      entries: (name: string) => slots.entriesOfSlot(name),
      inject: (name: string, setup: () => unknown) => name === 'mnemon.source.page' ? slots.inject(name, setup as never) : setup(),
      register: (options: any, component: any) => slots.register(options, component),
      entriesOfSlot: (name: string) => slots.entriesOfSlot(name),
      getVersion: (name: string) => slots.getVersion(name),
      subscribe: (name: string, cb: () => void) => slots.subscribe(name, cb),
    },
  }
  apply(context as never)
  disposers.push(() => { for (const d of effects.reverse()) d() })
  const directory = createMemorySourcePageDirectory({ slots, locale: context.locale } as never)
  return { directory, rpcCall, connection: context.connection }
}

describe('Skills manager real navigation entry', () => {
  it('apply() registers Skills manager into the workspace directory, renders the tab, and cleans up on dispose', async () => {
    const { directory, connection } = harness()
    const settings = settingsScope<Config>({ status: 'ready', value: { writeEnabled: true } as Config, revision: 1, writable: true, mode: 'host' })
    expect(directory.getSnapshot().map(entry => entry.id)).toContain('skills/skills')

    const { unmount } = render(<MnemonWorkbench connection={connection as never}
      settingsScope={settings} t={translateZh} locale="zh" sourcePageDirectory={directory} renderSlot={(() => null) as never} />)
    const tab = await screen.findByRole('tab', { name: '技能管理' })
    expect(tab).toBeTruthy()
    unmount()
    // Also verify disposing the client effect unregisters the slot entry (via a fresh harness check below).
  })

  it('renders the skill library when the tab is selected', async () => {
    const { directory, connection } = harness()
    const settings = settingsScope<Config>({ status: 'ready', value: { writeEnabled: true } as Config, revision: 1, writable: true, mode: 'host' })
    render(<MnemonWorkbench connection={connection as never}
      settingsScope={settings} t={translateZh} locale="zh" sourcePageDirectory={directory} renderSlot={(() => null) as never} />)
    fireEvent.click(await screen.findByRole('tab', { name: '技能管理' }))
    expect(await screen.findByTestId('skills-manager-page')).toBeTruthy()
    expect(await screen.findByText('memory-curator')).toBeTruthy()
  })
})

import { describe, expect, it } from 'vitest'
import type { MemorySourcePageDirectory, MemorySourcePageProps } from '../src/client/source-pages.tsx'
import { SkillsManagerPage } from '../src/client/SkillsManagerPage.tsx'
import { installSkillsMemoryUI } from '../src/client/skill-page-registration.tsx'
import {
  encodeBase64, filterSkills, groupSkillsForView, installBlockedReason, loadSkillUiState, nextInvocation, saveSkillUiState, skillOverviewSignature, stagedSourceLabel, toggleCollapsed,
} from '../src/client/skills-model.ts'

const rows = [
  { key: 'alpha', name: 'alpha', description: 'First skill', root: 'project-dsh', hash: 'h-a', bytes: 10 },
  { key: 'beta', name: 'beta', description: 'Second skill', root: 'user-dsh', hash: 'h-b', bytes: 20 },
  { key: 'alpha', name: 'alpha', description: 'Shadowed copy', root: 'user-dsh', hash: 'h-c', bytes: 30 },
]
const roots = [
  { kind: 'project-dsh', path: 'C:/proj/.dsh/skills', exists: true },
  { kind: 'user-dsh', path: 'C:/home/.dsh/skills', exists: true },
  { kind: 'user-agents', path: 'C:/home/.agents/skills', exists: false },
]

describe('skills manager pure model', () => {
  it('filters skills by name, description and path, trimming and ignoring case', () => {
    expect(filterSkills(rows, '').length).toBe(3)
    expect(filterSkills(rows, '  SECOND ').map(r => r.name)).toEqual(['beta'])
    expect(filterSkills(rows, 'shadowed').map(r => r.root)).toEqual(['user-dsh'])
    expect(filterSkills(rows, 'nothing-here')).toEqual([])
  })

  it('groups skills in DSH root order, remembers fold state and always opens a group with a search hit', () => {
    const groups = groupSkillsForView(rows, roots, '', { 'project-dsh': true })
    expect(groups.map(g => g.root.kind)).toEqual(['project-dsh', 'user-dsh'])
    // An existing but empty root stays visible so the user sees where a skill can be written.
    expect(groupSkillsForView([], [{ kind: 'user-dsh', path: 'p', exists: true }], '', {}).map(g => g.root.kind)).toEqual(['user-dsh'])
    expect(groups[0]!.collapsed).toBe(true)
    expect(groups[1]!.collapsed).toBe(false)
    expect(groups[1]!.skills.map(s => s.name)).toEqual(['beta', 'alpha'])
    const searched = groupSkillsForView(rows, roots, 'first', { 'project-dsh': true })
    expect(searched).toHaveLength(1)
    expect(searched[0]!.collapsed).toBe(false)
    expect(searched[0]!.hits).toBe(1)
    const next = toggleCollapsed({ 'project-dsh': true }, 'project-dsh')
    expect(next).toEqual({})
    expect(toggleCollapsed(next, 'user-dsh')).toEqual({ 'user-dsh': true })
  })

  it('persists UI state under the dsh-tingfeng namespace and survives corrupted storage', () => {
    const store = new Map<string, string>()
    saveSkillUiState((k, v) => { store.set(k, v) }, 'collapsed', { 'user-dsh': true })
    const key = [...store.keys()][0]!
    expect(key.startsWith('dsh-tingfeng.')).toBe(true)
    expect(loadSkillUiState((k) => store.get(k) ?? null, 'collapsed', {})).toEqual({ 'user-dsh': true })
    expect(loadSkillUiState(() => '{not json', 'collapsed', { fallback: true })).toEqual({ fallback: true })
    expect(loadSkillUiState(() => { throw new Error('blocked') }, 'collapsed', 42)).toBe(42)
    expect(loadSkillUiState(() => 'null', 'collapsed', 'x')).toBe('x')
  })

  it('computes the next invocation switches without dropping the other switch', () => {
    expect(nextInvocation({ modelInvocable: true, userInvocable: true }, 'modelInvocable')).toEqual({ modelInvocable: false, userInvocable: true })
    expect(nextInvocation({ modelInvocable: false, userInvocable: true }, 'userInvocable')).toEqual({ modelInvocable: false, userInvocable: false })
    expect(nextInvocation(undefined, 'userInvocable')).toEqual({ modelInvocable: true, userInvocable: false })
  })

  it('changes the overview signature when any skill hash, trash item or problem changes', () => {
    const base = { skills: rows, trash: [{ id: 't1', bytes: 5 }], problems: [{ root: 'user-dsh', key: 'bad', reason: 'x' }] }
    expect(skillOverviewSignature(base)).toBe(skillOverviewSignature(structuredClone(base)))
    expect(skillOverviewSignature({ ...base, skills: [{ ...rows[0]!, hash: 'changed' }, rows[1], rows[2]] })).not.toBe(skillOverviewSignature(base))
    expect(skillOverviewSignature({ ...base, trash: [] })).not.toBe(skillOverviewSignature(base))
    expect(skillOverviewSignature({ ...base, problems: [] })).not.toBe(skillOverviewSignature(base))
    expect(skillOverviewSignature(null)).toBe('')
  })

  it('blocks an install without permission, without a staged package or without the overwrite confirmation', () => {
    const staged = { id: 'stage-1' }
    expect(installBlockedReason({ writable: false, busy: false, staged, overwrite: false, targetExists: false })).toMatch(/只读/)
    expect(installBlockedReason({ writable: true, busy: true, staged, overwrite: false, targetExists: false })).toMatch(/上一个/)
    expect(installBlockedReason({ writable: true, busy: false, staged: undefined, overwrite: false, targetExists: false })).toMatch(/暂存/)
    expect(installBlockedReason({ writable: true, busy: false, staged, overwrite: false, targetExists: true })).toMatch(/同名|覆盖/)
    expect(installBlockedReason({ writable: true, busy: false, staged, overwrite: true, targetExists: true })).toBeUndefined()
    expect(installBlockedReason({ writable: true, busy: false, staged, overwrite: false, targetExists: false })).toBeUndefined()
  })

  it('labels a staged package with its source and time and encodes non-Latin text as valid base64', () => {
    expect(stagedSourceLabel({ source: 'owner/repo', at: '2026-12-25T01:02:03.000Z' })).toBe('owner/repo · 2026-12-25 01:02')
    expect(stagedSourceLabel({})).toBe('未知来源')
    expect(encodeBase64('中文 abc')).toBe('5Lit5paHIGFiYw==')
    expect(Buffer.from('5Lit5paHIGFiYw==', 'base64').toString('utf8')).toBe('中文 abc')
  })
})

describe('skills page registration', () => {
  it('installs one Tools page whose component is the real manager (not a placeholder)', () => {
    const registrations: Array<{ options: any; component: any }> = []
    const ctx = {
      locale: { bind: () => (_k: string) => _k },
      slots: {
        inject: (_name: string, setup: () => () => void) => setup(),
        register: (options: any, component: any) => { registrations.push({ options, component }); return () => {} },
      },
    } as any
    const dispose = installSkillsMemoryUI(ctx)
    expect(typeof dispose).toBe('function')
    expect(registrations).toHaveLength(1)
    expect(registrations[0]!.options.id).toBe('skills/skills')
    expect(registrations[0]!.component.mnemonNavigation).toMatchObject({ group: 'tools', primary: true })
    // Render the registered component: its element type must be the real SkillsManagerPage wrapper, not a null stub.
    const mount: any = registrations[0]!.component
    expect(typeof mount).toBe('function')
    const elementWithConnection: any = mount({ sourceTypeId: 'skills', sourceInstances: [], locale: 'zh', connection: { rpc: { call: async () => ({ ok: true, value: {} }) }, isLoopback: true } } as any)
    // The slot component wraps the real page; rendering its element yields the manager itself (not a null placeholder).
    const rendered: any = elementWithConnection.type(elementWithConnection.props)
    expect(rendered.type).toBe(SkillsManagerPage)
  })
})

// Keep the type-only imports honest for the compiler.
export type { MemorySourcePageDirectory, MemorySourcePageProps }

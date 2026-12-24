// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SkillsManagerPage } from '../src/client/SkillsManagerPage.tsx'
import type { ClientConnectionHandle } from '../src/host/protocol.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); try { localStorage.clear() } catch { /* ignore */ } })

const overview = {
  skills: [
    { key: 'alpha', name: 'alpha', description: 'First skill', root: 'user-dsh', rootPath: '/home/u/.dsh/skills', path: '/home/u/.dsh/skills/alpha/SKILL.md', layout: 'bundle', hash: 'h1', bytes: 80, modifiedAt: '2026-12-24T00:00:00Z', invocation: { modelInvocable: true, userInvocable: true }, resources: 0 },
  ],
  roots: [
    { kind: 'user-dsh', path: '/home/u/.dsh/skills', exists: true, writable: true, readonly: false, skills: [] },
  ],
  problems: [], trash: [],
}

function transport(overrides: { call?: (channel: string, endpoint: string, payload: any) => Promise<any> } = {}) {
  const call = vi.fn(async (channel: string, endpoint: string, payload: any = {}) => {
    if (overrides.call) { const custom = await overrides.call(channel, endpoint, payload); if (custom !== undefined) return custom }
    if (endpoint === 'skills-overview') return { ok: true, value: overview }
    if (endpoint === 'skills-market') return { ok: true, value: { items: [{ id: 'official-0', name: 'demo', repository: 'https://github.com/owner/demo', description: 'Demo skill', tags: [], source: 'owner/demo', ref: 'main', path: '' }] } }
    if (endpoint === 'skills-staged') return { ok: true, value: [] }
    if (endpoint === 'skills-preview') return { ok: true, value: { name: 'demo', description: 'Demo skill', source: 'owner/demo', path: '', files: [{ path: 'SKILL.md', bytes: 20, sha256: 'abc' }, { path: 'scripts/run.sh', bytes: 3, sha256: 'def', text: 'echo ok' }], content: '---\nname: demo\ndescription: Demo\n---\n\n# Demo body', repository: 'https://github.com/owner/demo', ref: 'main' } }
    if (endpoint === 'skills-stage') return { ok: true, value: { id: 'stage-1', name: 'demo', source: 'owner/demo', at: '2026-12-25T00:00:00Z', files: [{ path: 'SKILL.md', bytes: 20, sha256: 'abc' }] } }
    return { ok: true, value: {} }
  })
  const connection = { rpc: { call }, isLoopback: true } as unknown as ClientConnectionHandle
  return { call, connection }
}

describe('SkillsManagerPage smoke', () => {
  it('renders installed skills and exposes the three management views', async () => {
    const { connection } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    expect(await screen.findByText('alpha')).toBeTruthy()
    for (const name of ['本机技能', '技能市场', '回收站']) expect(screen.getByRole('tab', { name })).toBeTruthy()
    const skillRow = screen.getByRole('button', { name: /alpha/ })
    fireEvent.click(skillRow)
    expect(await screen.findByRole('button', { name: '保存' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'SKILL.md' })).toBeTruthy()
  })

  it('previews full SKILL.md and file text with the fixed Chinese safety notice, and only stages after review', async () => {
    const { connection, call } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    await screen.findByText('alpha')
    fireEvent.click(screen.getByRole('tab', { name: '技能市场' }))
    await screen.findByText('demo')
    fireEvent.click(screen.getByRole('button', { name: '预览这个精选' }))
    const preview = await screen.findByTestId('skill-preview')
    expect(within(preview).getByText('第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。')).toBeTruthy()
    expect(within(preview).getByTestId('skill-preview-content').textContent).toContain('# Demo body')
    fireEvent.click(within(preview).getByRole('tab', { name: '附带文件' }))
    fireEvent.click(within(preview).getByRole('button', { name: 'scripts/run.sh' }))
    expect(within(preview).getByTestId('preview-file-content').textContent).toBe('echo ok')
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-save' || endpoint === 'skills-install')).toBe(false)
    // Downloading to staging is the only write before the person confirms installation.
    fireEvent.click(within(preview).getByRole('button', { name: '下载到暂存区' }))
    await waitFor(() => expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-stage')).toBe(true))
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-install')).toBe(false)
  })

  it('never writes a skill during preview; enabling requires a second explicit confirmation', async () => {
    const { connection, call } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    await screen.findByText('alpha')
    fireEvent.click(screen.getByRole('tab', { name: '技能市场' }))
    await screen.findByRole('button', { name: '预览这个精选' })
    fireEvent.click(screen.getByRole('button', { name: '预览这个精选' }))
    await screen.findByTestId('skill-preview')
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-stage' || endpoint === 'skills-install')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '下载到暂存区' }))
    const install = await screen.findByRole('button', { name: '确认启用' })
    fireEvent.click(install)
    await waitFor(() => expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-install')).toBe(true))
    const installCall = call.mock.calls.find(([, endpoint]) => endpoint === 'skills-install')!
    expect(installCall[2]).toMatchObject({ confirm: true, root: 'user-dsh', id: 'stage-1' })
  })
})

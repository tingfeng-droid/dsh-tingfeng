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
    if (endpoint === 'skills-staged') return { ok: true, value: [] }
    if (endpoint === 'skills-preview') return { ok: true, value: { name: 'demo', description: 'Local demo', source: 'local-directory:demo', path: '', files: [{ path: 'SKILL.md', bytes: 20, sha256: 'abc' }, { path: 'scripts/run.sh', bytes: 3, sha256: 'def', text: 'echo ok' }], content: '---\nname: demo\ndescription: Demo\n---\n\n# Demo body' } }
    if (endpoint === 'skills-stage') return { ok: true, value: { id: 'stage-1', name: 'demo', source: 'local-directory:demo', at: '2026-12-25T00:00:00Z', files: [{ path: 'SKILL.md', bytes: 20, sha256: 'abc' }] } }
    return { ok: true, value: {} }
  })
  const connection = { rpc: { call }, isLoopback: true } as unknown as ClientConnectionHandle
  return { call, connection }
}

async function previewLocalDir() {
  fireEvent.click(screen.getByText('从本地导入技能'))
  const input = screen.getByRole('textbox', { name: '本地目录路径' })
  fireEvent.change(input, { target: { value: '/tmp/local/demo' } })
  fireEvent.click(screen.getByRole('button', { name: '预览本地包' }))
  return screen.findByTestId('skill-preview')
}

describe('SkillsManagerPage smoke (P1-3 B: local library only, no skill market)', () => {
  it('renders installed skills with only the two local tabs and never calls skills-market', async () => {
    const { connection, call } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    expect(await screen.findByText('alpha')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '本机技能' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '回收站' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '技能市场' })).toBeNull()
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-market')).toBe(false)
    const skillRow = screen.getByRole('button', { name: /alpha/ })
    fireEvent.click(skillRow)
    expect(await screen.findByRole('button', { name: '保存' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'SKILL.md' })).toBeTruthy()
  })

  it('previews a local package full SKILL.md and file text with the Chinese safety notice, and only stages after review', async () => {
    const { connection, call } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    await screen.findByText('alpha')
    const preview = await previewLocalDir()
    expect(call.mock.calls.find(([, endpoint]) => endpoint === 'skills-preview')?.[2]).toMatchObject({ localPath: '/tmp/local/demo' })
    expect(within(preview).getByText('第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。')).toBeTruthy()
    expect(within(preview).getByTestId('skill-preview-content').textContent).toContain('# Demo body')
    fireEvent.click(within(preview).getByRole('tab', { name: '附带文件' }))
    fireEvent.click(within(preview).getByRole('button', { name: 'scripts/run.sh' }))
    expect(within(preview).getByTestId('preview-file-content').textContent).toBe('echo ok')
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-save' || endpoint === 'skills-install')).toBe(false)
    fireEvent.click(within(preview).getByRole('button', { name: '保存到暂存区' }))
    await waitFor(() => expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-stage')).toBe(true))
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-install')).toBe(false)
  })

  it('never writes a skill during preview; enabling requires a second explicit confirmation', async () => {
    const { connection, call } = transport()
    render(<SkillsManagerPage connection={connection} locale="zh" writable active />)
    await screen.findByText('alpha')
    await previewLocalDir()
    expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-stage' || endpoint === 'skills-install')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '保存到暂存区' }))
    const install = await screen.findByRole('button', { name: '确认启用' })
    fireEvent.click(install)
    await waitFor(() => expect(call.mock.calls.some(([, endpoint]) => endpoint === 'skills-install')).toBe(true))
    const installCall = call.mock.calls.find(([, endpoint]) => endpoint === 'skills-install')!
    expect(installCall[2]).toMatchObject({ confirm: true, root: 'user-dsh', id: 'stage-1' })
  })
})

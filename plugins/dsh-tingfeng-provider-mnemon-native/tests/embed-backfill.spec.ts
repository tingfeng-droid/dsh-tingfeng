import { describe, expect, it, vi } from 'vitest'
import { MnemonNativeProvider } from '../src/index.ts'
import type { MemoryBody, MemorySpaceNativeRunner } from 'dsh-tingfeng-source-memory-spaces/provider-sdk'

const body = { id: 'default' } as unknown as MemoryBody

describe('Native Provider automatic embedding backfill', () => {
  it('fills the exact vector with `embed <id>` when remember reports embedded:false, and never re-writes the row', async () => {
    const runJson = vi.fn<MemorySpaceNativeRunner['runJson']>()
      .mockResolvedValueOnce({ action: 'added', id: 'abc-123', embedded: false })
      .mockResolvedValueOnce({ status: 'embedded', id: 'abc-123' })
    const provider = new MnemonNativeProvider({ runJson, runText: vi.fn(async () => '') })
    const res = await provider.remember(body, { content: '蓝莓蛋糕烘焙温度测试' })
    expect(res).toMatchObject({ id: 'abc-123', embedded: false })
    expect(runJson).toHaveBeenCalledTimes(2)
    expect(runJson.mock.calls[1]?.[0]).toEqual(['embed', 'abc-123'])
    expect(runJson.mock.calls[0]?.[0][0]).toBe('remember')
  })

  it('keeps the committed write when the best-effort vector fill fails', async () => {
    const runJson = vi.fn<MemorySpaceNativeRunner['runJson']>()
      .mockResolvedValueOnce({ action: 'added', id: 'abc-456', embedded: false })
      .mockRejectedValueOnce(new Error('ollama offline'))
    const provider = new MnemonNativeProvider({ runJson, runText: vi.fn(async () => '') })
    await expect(provider.remember(body, { content: '测试补向量失败不丢正文' })).resolves.toMatchObject({ id: 'abc-456' })
  })

  it('runs `embed --all` after a bulk rememberMany import so archived runtime entries receive vectors', async () => {
    const runJson = vi.fn<MemorySpaceNativeRunner['runJson']>()
      // allNativeInsights read
      .mockResolvedValueOnce([])
      // import
      .mockResolvedValueOnce({ imported: 1, updated: 0, skipped: 0, errors: 0, results: [{ index: 0, action: 'added', content: '归档条目' }], auto_pruned_ids: [] })
    const runText = vi.fn<MemorySpaceNativeRunner['runText']>(async () => 'backfill_complete')
    const provider = new MnemonNativeProvider({ runJson, runText })
    await provider.rememberMany(body, [{ content: '归档条目' }])
    expect(runText).toHaveBeenCalledTimes(1)
    expect(runText.mock.calls[0]?.[0]).toEqual(['embed', '--all'])
    expect(runText.mock.calls[0]?.[1]).toMatchObject({ store: 'default' })
  })

  it('does not run `embed --all` when rememberMany only reused existing rows (zero imports)', async () => {
    const runJson = vi.fn<MemorySpaceNativeRunner['runJson']>()
      .mockResolvedValueOnce([{ id: 'exist-1', content: '已存在条目' }])
    const runText = vi.fn(async () => '')
    const provider = new MnemonNativeProvider({ runJson, runText })
    await provider.rememberMany(body, [{ content: '已存在条目' }])
    expect(runText).not.toHaveBeenCalled()
  })
})

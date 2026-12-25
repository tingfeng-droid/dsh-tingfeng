import { describe, expect, it, vi } from 'vitest'
import { withShortIds } from '../src/host/tools.ts'

function fakeStore() {
  const assigned: Array<{ id: string; store: string }> = []
  return {
    assigned,
    store: {
      assign(id: string, body: string) {
        assigned.push({ id, store: body })
        return { handle: 'Z001' }
      },
    } as never,
  }
}

describe('withShortIds only assigns handles for the indexed default space', () => {
  it('assigns handles to default rows and triggers index rebuild', () => {
    const { store, assigned } = fakeStore()
    const onChange = vi.fn()
    withShortIds({ writtenIds: [{ id: 'a' }] }, 'Title\nbody', store, onChange)
    expect(assigned).toEqual([{ id: 'a', store: 'default' }])
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('skips non-default archive spaces (no Z handle, no index rebuild)', () => {
    const { store, assigned } = fakeStore()
    const onChange = vi.fn()
    const res = withShortIds({ writtenIds: [{ id: 'b', memoryBodyId: '480-archive' }] }, 'Title\nbody', store, onChange) as Record<string, unknown>
    expect(assigned).toEqual([])
    expect(onChange).not.toHaveBeenCalled()
    expect(res.shortIds).toBeUndefined()
  })
})
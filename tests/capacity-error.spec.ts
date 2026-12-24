import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { errorMessage } from '../src/host/error-message.ts'
import { sourceFailure } from '../src/host/source-session.ts'
import { runtimeLocked, type RuntimeWriteContext } from '../src/host/runtime-capacity.ts'
import type { RuntimeMemoryMutation } from 'dsh-tingfeng-source-runtime/contracts'

const request: RuntimeMemoryMutation = { action: 'add', target: 'memory', content: 'Pending fact.' }

describe('capacity error recognition and readable messages (#642)', () => {
  it('recognizes serialized and foreign-realm runtime-capacity failures as Source failures', () => {
    const named = Object.assign(new Error('capacity'), { code: 'runtime-capacity', used: 1, projected: 2, limit: 1 })
    const serialized = JSON.parse(JSON.stringify(named))
    const foreign = runInNewContext('Object.assign(new Error(message), { code: "runtime-capacity", used: 1, projected: 2, limit: 1 })', { message: 'capacity' })
    for (const value of [named, serialized, foreign]) expect(sourceFailure(value, 'runtime-capacity')).toBe(true)
    expect(sourceFailure({ code: 'other' }, 'runtime-capacity')).toBe(false)
    expect(sourceFailure('runtime-capacity', 'runtime-capacity')).toBe(false)
  })

  it('reads a message without dumping arbitrary fields, and falls back for opaque values', () => {
    expect(errorMessage(new Error('Archive destination unavailable.'))).toBe('Archive destination unavailable.')
    expect(errorMessage({ message: 'Serialized reason.', private: 'SECRET-DO-NOT-LEAK' })).toBe('Serialized reason.')
    expect(errorMessage({ private: 'SECRET' })).toBe('Operation failed without a readable error message.')
    expect(errorMessage(new Error('[object Object]'))).toBe('Operation failed without a readable error message.')
    expect(errorMessage('[object Object]')).toBe('Operation failed without a readable error message.')
  })

  it('enters maintenance for a JSON-serialized capacity failure and reports the original capacity reason when maintenance fails', async () => {
    const commit = vi.fn(async () => { throw JSON.parse(JSON.stringify(Object.assign(new Error('Would exceed memory runtime memory capacity: 632 bytes (current 299, limit 512).'), { code: 'runtime-capacity', used: 299, projected: 632, limit: 512 }))) })
    const read = vi.fn(async () => ({ revision: 'r1', requiresMaintenance: false }))
    const context = {
      runtime: { read },
      inspectRuntime: { read },
      maintain: true,
      commit,
      memorySpaces: async () => undefined,
    } as unknown as RuntimeWriteContext
    await expect(runtimeLocked({ migrations: 0 } as never, context, request, new AbortController().signal)).rejects.toThrow(/Runtime memory capacity exceeded: 632 bytes \(current 299, limit 512\)/u)
    expect(commit).toHaveBeenCalledTimes(2) // first overflow, then the maintenance-plan says everything already fits
    expect(read).toHaveBeenCalledWith('maintenance-plan', request, expect.any(AbortSignal))
  })
})

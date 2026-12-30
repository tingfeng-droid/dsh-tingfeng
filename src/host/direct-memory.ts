import { mutationResultCommitted } from './receipts.ts'
import type { ShortIdStore } from './short-ids.ts'
import type { SourceSession } from './source-session.ts'
import type { MemoryMutationReceipt } from '../core/contracts/index.ts'

/**
 * Shared post-write hooks for every mechanical memory write: model tools, the
 * `/mnemon` command and WebUI supervision all allocate Z handles in `default`
 * and notify the cold-library index through these exact callbacks.
 */
export interface DirectWriteHooks {
  readonly shortIds?: ShortIdStore
  readonly onLibraryChange?: () => void
}

export type DirectWriteHooksResolver = () => DirectWriteHooks

type ActionSource = Pick<SourceSession, 'action'>

function unwrapReceipt(receipt: MemoryMutationReceipt): Record<string, unknown> {
  const details = receipt.details
  const result = typeof details === 'object' && details !== null && !Array.isArray(details) && 'result' in details ? details.result : details
  return {
    ...(typeof result === 'object' && result !== null && !Array.isArray(result) ? result as Record<string, unknown> : { result }),
    memoryReceipt: {
      status: receipt.status,
      completion: receipt.completion,
      ...(receipt.committedAt === undefined ? {} : { committedAt: receipt.committedAt }),
    },
  }
}

/**
 * Run a View Source Action mechanically and return the compact receipt wrapper
 * shared by model tools and non-model callers.
 */
export async function runViewSourceAction(source: ActionSource, actionId: string, input: unknown, writeEnabled: boolean, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const receipt = await source.action(actionId, input, offer => writeEnabled && offer.authority === undefined, signal)
  return unwrapReceipt(receipt)
}

/**
 * Extract the durable ids a direct write committed. Delegated receipts carried
 * `writtenIds`; direct `memory-spaces` writes return `{ id, memoryBodyId }` with a
 * committed `memoryReceipt`.
 */
export function writtenEntriesOf(result: unknown): Array<{ id: string; memoryBodyId?: string }> {
  if (result === null || typeof result !== 'object') return []
  const record = result as Record<string, unknown>
  if (Array.isArray(record.writtenIds)) {
    return record.writtenIds.filter((row): row is { id: string; memoryBodyId?: string } =>
      typeof row === 'object' && row !== null && typeof (row as { id?: unknown }).id === 'string')
  }
  if (!mutationResultCommitted(record) || typeof record.id !== 'string' || record.id === '') return []
  return [{ id: record.id, ...(typeof record.memoryBodyId === 'string' ? { memoryBodyId: record.memoryBodyId } : {}) }]
}

/**
 * Allocate Z handles for committed rows written to the main `default` space and
 * trigger the index debounce callback. Other spaces never receive Z handles.
 */
export function withShortIds(result: unknown, content: string, shortIds: ShortIdStore | undefined, onChange?: () => void): unknown {
  if (result === null || typeof result !== 'object') return result
  const written = writtenEntriesOf(result)
  if (written.length === 0) return result
  if (shortIds !== undefined) {
    const title = content.split('\n')[0]?.trim().slice(0, 120) ?? ''
    const handles: Array<{ handle: string; id: string }> = []
    for (const row of written) {
      if ((row.memoryBodyId ?? 'default') !== 'default') continue
      try {
        const { handle } = shortIds.assign(row.id, 'default', title)
        handles.push({ handle, id: row.id })
      } catch { /* one unnameable row must not cost the others their handle */ }
    }
    if (handles.length > 0) {
      onChange?.()
      return { ...(result as Record<string, unknown>), shortIds: handles }
    }
  }
  // Without a handle table (or an unassigned handle) a committed default write still refreshes the index.
  const wroteDefault = written.some(row => (row.memoryBodyId ?? 'default') === 'default')
  if (wroteDefault) onChange?.()
  return result
}

/** Post-write cleanup for a committed forget: release its Z handle and refresh the index. */
export function completeDirectForget(result: unknown, id: string, memoryBodyId: string | undefined, hooks: DirectWriteHooks): unknown {
  if (mutationResultCommitted(result)) {
    if (hooks.shortIds !== undefined) {
      try { hooks.shortIds.release(id, memoryBodyId ?? 'default') } catch { /* the handle table is a convenience */ }
    }
    hooks.onLibraryChange?.()
  }
  return result
}

const FAILED_STATES = new Set(['canceled', 'cancelled', 'error', 'failed'])
const COMMITTED_STATES = new Set([
  'added', 'committed', 'completed', 'created', 'deleted', 'forgotten', 'imported', 'invalidated', 'linked', 'merged', 'removed', 'replaced', 'stored', 'succeeded', 'success', 'updated',
])

function completionOf(result: Record<string, unknown>): 'committed' | 'failed' | 'partial' {
  const states = [result.action, result.status, result.state]
    .filter((entry): entry is string => typeof entry === 'string')
    .map(entry => entry.trim().toLowerCase())
  if (result.success === false || result.ok === false || states.some(state => FAILED_STATES.has(state))) return 'failed'
  if (states.some(state => COMMITTED_STATES.has(state))) return 'committed'
  return 'partial'
}

/**
 * Mechanical Source management write (`remember`/`forget`) for callers that do
 * not run inside a pinned model turn: `/mnemon`, WebUI remember and supervision.
 * It reaches the exact same `MemorySpacesService.remember` / `forget` methods and
 * wraps the Source result in a standard `memoryReceipt` for the shared post-write logic.
 */
export async function runMechanicalMemoryMutation(
  source: Pick<SourceSession, 'mutate' | 'read'>,
  operation: 'remember' | 'forget' | 'link',
  input: Record<string, unknown>,
  writeEnabled: boolean,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!writeEnabled) throw new Error('dsh-tingfeng is configured read-only (writeEnabled: false)')
  if (operation === 'remember') {
    const bodyId = typeof input.memoryBodyId === 'string' && input.memoryBodyId.trim() !== '' ? input.memoryBodyId.trim() : 'default'
    const directory = await source.read<{ items?: Array<{ id: string; active?: boolean }> }>('body-directory', null, signal)
    let body = (directory.items ?? []).find(item => item.id === bodyId)
    if (body === undefined && bodyId === 'default') {
      // A fresh installation has no Memory Space yet, and model tools cannot create
      // one in 3.0. Creating the first native space yields id 'default'; other
      // (non-default) targets are still never auto-created.
      await source.mutate('body-create', {
        name: 'Default',
        description: 'Main default memory space',
        active: true,
      }, signal)
      const refreshed = await source.read<{ items?: Array<{ id: string; active?: boolean }> }>('body-directory', null, signal)
      body = (refreshed.items ?? []).find(item => item.id === bodyId)
    }
    if (body === undefined) throw new Error(`Memory Space ${bodyId} does not exist; automatic space creation is not performed`)
    if (body.active !== true) throw new Error(`Memory Space ${bodyId} is switched off; switch it on in the Mnemon settings page before writing`)
  }
  const payload = operation === 'remember' ? { ...input, memoryBodyId: (typeof input.memoryBodyId === 'string' && input.memoryBodyId.trim() !== '' ? input.memoryBodyId.trim() : 'default') } : input
  const value = await source.mutate<Record<string, unknown>>(operation, payload, signal)
  const record = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : { result: value }
  const completion = completionOf(record)
  return {
    ...record,
    memoryReceipt: {
      status: completion === 'failed' ? 'failed' : completion === 'committed' ? 'succeeded' : 'partial',
      completion,
      ...(completion === 'committed' ? { committedAt: new Date().toISOString() } : {}),
    },
  }
}

const UNEMBEDDED_DIRECT_HINT = 'Saved to the library, but without a vector it cannot be found by vector search until a model is configured and embedding runs again.'

/** Map a mechanical remember result onto the `supervise` RPC result shape for the UI. */
export function toSupervisedWritebackResult(result: Record<string, unknown>, sessionId: string): import('./protocol.ts').SupervisedWritebackResult {
  const committed = result.memoryReceipt !== undefined
    && typeof result.memoryReceipt === 'object'
    && (result.memoryReceipt as { completion?: unknown }).completion === 'committed'
  const id = committed && typeof result.id === 'string' ? result.id : undefined
  const memoryBodyId = typeof result.memoryBodyId === 'string' ? result.memoryBodyId : 'default'
  const action = typeof result.action === 'string' ? result.action : 'unknown'
  const unembedded = committed && result.embedded === false && id !== undefined ? [{ memoryBodyId, id }] : undefined
  return {
    delegated: false,
    runId: '',
    provider: 'host',
    action,
    summary: committed ? `Stored in Memory Space ${memoryBodyId}` : `Memory write returned ${action}`,
    memoryBodyIds: id !== undefined ? [memoryBodyId] : [],
    ...(id !== undefined ? { writtenIds: [{ id, memoryBodyId }] } : {}),
    ...(unembedded === undefined ? {} : { unembedded, hint: UNEMBEDDED_DIRECT_HINT }),
    ...(result.memoryReceipt === undefined ? {} : { memoryReceipt: result.memoryReceipt as { status: 'succeeded' | 'failed' | 'partial' | 'unknown'; completion: 'committed' | 'not-committed' | 'unknown'; committedAt?: string } }),
    sessionId,
  }
}

/**
 * Worker-thread host for the local fusion sidecar so synchronous node:sqlite
 * sync/search never blocks the DSH main event loop.
 */
import { parentPort, workerData } from 'node:worker_threads'
import type { ResolvedLocalFusionConfig } from '../contracts.ts'
import { LocalFusionIndex, type LocalFusionSearchResult, type LocalFusionSpaceRef, type LocalFusionSyncReport } from './index.ts'

export interface LocalFusionWorkerRequest {
  id: number
  op: 'sync'
  spaces: LocalFusionSpaceRef[]
}
export interface LocalFusionWorkerSearchRequest {
  id: number
  op: 'search'
  spaceId: string
  query: string
  options: { limit: number; nowMs?: number }
}
export type LocalFusionWorkerMessage = LocalFusionWorkerRequest | LocalFusionWorkerSearchRequest
export type LocalFusionWorkerResponse =
  | { id: number; ok: true; result: LocalFusionSyncReport | LocalFusionSearchResult }
  | { id: number; ok: false; error: string }

const port = parentPort
if (port !== null) {
  const data = workerData as { path: string; config: ResolvedLocalFusionConfig }
  const index = new LocalFusionIndex(data.path, data.config)
  port.on('message', (request: LocalFusionWorkerMessage) => {
    try {
      const result = request.op === 'sync'
        ? index.syncSpaces(request.spaces)
        : index.searchSpace(request.spaceId, request.query, request.options)
      port.postMessage({ id: request.id, ok: true, result } satisfies LocalFusionWorkerResponse)
    } catch (error) {
      port.postMessage({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) } satisfies LocalFusionWorkerResponse)
    }
  })
  port.on('close', () => index.close())
}

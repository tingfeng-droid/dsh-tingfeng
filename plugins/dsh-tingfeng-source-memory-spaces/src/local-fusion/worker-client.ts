import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { ResolvedLocalFusionConfig } from '../contracts.ts'
import type { LocalFusionSearchResult, LocalFusionSpaceRef, LocalFusionSyncReport } from './index.ts'
import type { LocalFusionWorkerResponse } from './worker.ts'

function workerEntry(): URL {
  const candidates = [
    new URL('./worker.js', import.meta.url),
    new URL('./worker.ts', import.meta.url),
    new URL('./local-fusion/worker.js', import.meta.url),
  ]
  for (const candidate of candidates) {
    try {
      if (existsSync(fileURLToPath(candidate))) return candidate
    } catch {
      // Try the next candidate.
    }
  }
  return candidates[1]!
}

/** Async facade over a persistent worker thread owning one LocalFusionIndex. */
export class LocalFusionWorker {
  private readonly worker: Worker
  private readonly pending = new Map<number, { resolve: (value: LocalFusionSyncReport | LocalFusionSearchResult) => void; reject: (error: Error) => void }>()
  private sequence = 0
  private closed = false

  constructor(path: string, config: ResolvedLocalFusionConfig) {
    const entry = workerEntry()
    // Source-mode (tests) executes the TypeScript worker with type transforms;
    // the built package runs the compiled .js worker with no extra flags.
    const execArgv = entry.pathname.endsWith('.ts') ? ['--experimental-transform-types'] : []
    this.worker = new Worker(entry, { workerData: { path, config }, execArgv })
    this.worker.on('message', (response: LocalFusionWorkerResponse) => {
      const waiter = this.pending.get(response.id)
      if (waiter === undefined) return
      this.pending.delete(response.id)
      if (response.ok) waiter.resolve(response.result)
      else waiter.reject(new Error(response.error))
    })
    const fail = (error: Error): void => {
      for (const waiter of this.pending.values()) waiter.reject(error)
      this.pending.clear()
    }
    this.worker.on('error', fail)
    this.worker.on('exit', code => {
      if (!this.closed) fail(new Error(`local fusion worker exited with code ${code}`))
    })
  }

  private request(request: Record<string, unknown>): Promise<LocalFusionSyncReport | LocalFusionSearchResult> {
    if (this.closed) return Promise.reject(new Error('local fusion worker is closed'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker.postMessage({ ...request, id })
    })
  }

  async syncSpaces(spaces: readonly LocalFusionSpaceRef[]): Promise<LocalFusionSyncReport> {
    return await this.request({ op: 'sync', spaces: [...spaces] }) as LocalFusionSyncReport
  }

  async searchSpace(spaceId: string, query: string, options: { limit: number; nowMs?: number }): Promise<LocalFusionSearchResult> {
    return await this.request({ op: 'search', spaceId, query, options }) as LocalFusionSearchResult
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.pending.values()) waiter.reject(new Error('local fusion worker closed'))
    this.pending.clear()
    void this.worker.terminate()
  }
}

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ResolvedConfig } from './config.ts'
import { withMemoryStorageLock } from '../sdk/storage-lock.ts'

export interface StorageRoot {
  effectiveDataDir(): string
  withExclusive<T>(operation: () => T | Promise<T>): Promise<T>
}

function expandDirectory(value: string): string {
  return resolve(value === '~' ? homedir() : value.startsWith('~/') ? join(homedir(), value.slice(2)) : value)
}

/** Host owns one global root (or the user's explicit dataDir); workspace-split sub-libraries were removed in 3.0. */
function storageDirectory(config: Pick<ResolvedConfig, 'storageScope' | 'dataDir'>): string {
  const globalRoot = process.env.MNEMON_DATA_DIR?.trim() || '~/.mnemon'
  return expandDirectory(config.dataDir ?? globalRoot)
}

export function createStorageRoot(config: Pick<ResolvedConfig, 'storageScope' | 'dataDir'>, _workspaceRoot?: string): StorageRoot {
  const directory = storageDirectory(config)
  return {
    effectiveDataDir: () => directory,
    withExclusive: operation => withMemoryStorageLock(directory, operation),
  }
}

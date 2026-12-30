/**
 * Read-only SQLite access to a native store's database snapshot (`<dataDir>/data/<store>/mnemon.db`).
 *
 * `node:sqlite` is loaded lazily so a runtime without it (or without FTS5) fails
 * only the local retrieval helper that needs it, never plugin loading. Every
 * helper here opens read-only and never creates or upgrades the source store.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MEMORY_SPACES_DIRECTORY, MEMORY_SPACE_DATABASE_FILE } from './contracts.ts'

export type NativeDatabase = import('node:sqlite').DatabaseSync
type NativeDatabaseCtor = typeof import('node:sqlite').DatabaseSync

let loaded: { ctor: NativeDatabaseCtor } | { unavailable: string } | undefined

export function loadNativeSqlite(): { ctor: NativeDatabaseCtor } | { unavailable: string } {
  if (loaded !== undefined) return loaded
  try {
    const module = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
    if (typeof module.DatabaseSync !== 'function') {
      loaded = { unavailable: 'node:sqlite DatabaseSync is unavailable' }
      return loaded
    }
    loaded = { ctor: module.DatabaseSync }
  } catch (error) {
    loaded = { unavailable: error instanceof Error ? error.message : String(error) }
  }
  return loaded
}

export function nativeDatabasePath(dataDir: string, store: string): string {
  return join(dataDir, MEMORY_SPACES_DIRECTORY, store, MEMORY_SPACE_DATABASE_FILE)
}

/** Open a source store as an immutable-style read-only snapshot; never writes WAL/Shm files. */
export function openNativeSnapshot(dbPath: string): NativeDatabase {
  const sqlite = loadNativeSqlite()
  if ('unavailable' in sqlite) throw new Error(`native sqlite is unavailable: ${sqlite.unavailable}`)
  // A plain read-only connection to a WAL-mode database creates -shm/-wal sidecars
  // and leaves them behind; `immutable=1` reads the main database file without
  // creating anything. A settled Mnemon store checkpoints its WAL on close, and
  // the next sync picks up anything committed after this short-lived snapshot.
  const db = new sqlite.ctor(`${pathToFileURL(dbPath).href}?immutable=1`, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout = 1000')
  } catch {
    // A connection-local pragma failure leaves the plain snapshot read intact.
  }
  return db
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size))
  return result
}

const CONTENT_LOOKUP_CHUNK = 200

/** Byte-identical active content -> first matching insight id, via one snapshot query per chunk. */
export function nativeExactContentMatches(dbPath: string, contents: readonly string[]): Map<string, { id: string; content: string }> {
  const unique = [...new Set(contents)]
  const matches = new Map<string, { id: string; content: string }>()
  if (unique.length === 0 || !existsSync(dbPath)) return matches
  const db = openNativeSnapshot(dbPath)
  try {
    for (const chunk of chunks(unique, CONTENT_LOOKUP_CHUNK)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = db.prepare(`SELECT id, content FROM insights WHERE deleted_at IS NULL AND content IN (${placeholders})`).all(...chunk) as Array<Record<string, unknown>>
      for (const row of rows) {
        if (typeof row.id !== 'string' || typeof row.content !== 'string') continue
        if (!matches.has(row.content)) matches.set(row.content, { id: row.id, content: row.content })
      }
    }
  } finally {
    db.close()
  }
  return matches
}

/** Full contents for the selected ids from the same read-only snapshot; missing ids are omitted. */
export function nativeReadContents(dbPath: string, ids: readonly string[]): Map<string, string> {
  const unique = [...new Set(ids)]
  const contents = new Map<string, string>()
  if (unique.length === 0 || !existsSync(dbPath)) return contents
  const db = openNativeSnapshot(dbPath)
  try {
    for (const chunk of chunks(unique, CONTENT_LOOKUP_CHUNK)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = db.prepare(`SELECT id, content FROM insights WHERE deleted_at IS NULL AND id IN (${placeholders})`).all(...chunk) as Array<Record<string, unknown>>
      for (const row of rows) {
        if (typeof row.id === 'string' && typeof row.content === 'string') contents.set(row.id, row.content)
      }
    }
  } finally {
    db.close()
  }
  return contents
}

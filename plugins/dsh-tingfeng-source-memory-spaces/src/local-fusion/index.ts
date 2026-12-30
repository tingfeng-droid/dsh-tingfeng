/**
 * Local sidecar retrieval index (FTS5) fused with tag/entity exact matches,
 * one-hop relation diffusion and a deterministic time-window route.
 *
 * The index mirrors active memories from each native store's `mnemon.db` into
 * a separate SQLite file under the Source's data directory. Source stores are
 * only ever opened read-only; the sidecar is incrementally refreshed from a
 * light fingerprint. Any failure is reported to the caller, which falls back to
 * the CLI retrieval path.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Insight, ResolvedLocalFusionConfig } from '../contracts.ts'
import { loadNativeSqlite, openNativeSnapshot, type NativeDatabase } from '../native-sqlite.ts'
import { extractExactTerms, extractRiskyTerms, indexTokens, jaccard, matchAllQuery, matchAnyQuery, normalizeTerm, quoteFtsToken, tokenSet, tokenizeText } from './tokenizer.ts'
import { parseTimeWindow, stripTimeExpressions } from './time-window.ts'

/** Private SQLite application_id identifying sidecars owned by this plugin. */
export const LOCAL_FUSION_APPLICATION_ID = 1413893208

export interface LocalFusionSpaceRef {
  id: string
  dbPath: string
}

export interface LocalFusionSyncReport {
  synced: string[]
  failures: Array<{ spaceId: string; reason: string }>
}

export interface LocalFusionRoutes {
  lexicalRank?: number
  exactRank?: number
  relationRank?: number
  timeRank?: number
}

export interface LocalFusionHit {
  insight: Insight
  score: number
  routes: LocalFusionRoutes
}

export interface LocalFusionSearchResult {
  hits: LocalFusionHit[]
  diagnostics: {
    spaceId: string
    tokens: number
    lexical: number
    exact: number
    relation: number
    time: number
    candidates: number
    topScore: number
  }
}

interface DocRow {
  rowid: number
  insight_id: string
  content: string
  category: string | null
  importance: number | null
  effective_importance: number | null
  created_ms: number | null
  updated_ms: number | null
  created_at: string | null
  tags_json: string
  entities_json: string
}

interface SourceDocRow {
  id?: unknown
  content?: unknown
  category?: unknown
  importance?: unknown
  effective_importance?: unknown
  tags?: unknown
  entities?: unknown
  created_at?: unknown
  updated_at?: unknown
}

const SIDECAR_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS doc (
  rowid INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id TEXT NOT NULL,
  insight_id TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT,
  importance REAL,
  effective_importance REAL,
  created_ms INTEGER,
  updated_ms INTEGER,
  created_at TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE(space_id, insight_id)
);
CREATE INDEX IF NOT EXISTS doc_space ON doc(space_id);
CREATE INDEX IF NOT EXISTS doc_created ON doc(space_id, created_ms);
CREATE TABLE IF NOT EXISTS doc_tag (
  space_id TEXT NOT NULL,
  insight_id TEXT NOT NULL,
  term TEXT NOT NULL,
  PRIMARY KEY (space_id, insight_id, term)
);
CREATE INDEX IF NOT EXISTS doc_tag_term ON doc_tag(space_id, term);
CREATE TABLE IF NOT EXISTS doc_entity (
  space_id TEXT NOT NULL,
  insight_id TEXT NOT NULL,
  term TEXT NOT NULL,
  PRIMARY KEY (space_id, insight_id, term)
);
CREATE INDEX IF NOT EXISTS doc_entity_term ON doc_entity(space_id, term);
-- Contentless FTS: tokens are indexed once and never stored as a second copy of the body.
CREATE VIRTUAL TABLE IF NOT EXISTS doc_fts USING fts5(tokens, content='', contentless_delete=1, tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS edge (
  space_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  edge_type TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (space_id, source_id, target_id, edge_type)
);
CREATE INDEX IF NOT EXISTS edge_source ON edge(space_id, source_id);
CREATE INDEX IF NOT EXISTS edge_target ON edge(space_id, target_id);
`

const FETCH_CHUNK = 200
const MAX_POOL = 200
const RELATION_SEEDS = 3

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function timestampMs(value: unknown): number | null {
  if (typeof value !== 'string' || value === '') return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function parseJsonList(value: unknown): string[] {
  if (typeof value !== 'string' || value === '') return []
  try {
    const parsed = JSON.parse(value) as unknown
    return stringList(parsed)
  } catch {
    return []
  }
}

function normalizeList(values: readonly string[]): string[] {
  return [...new Set(values.map(normalizeTerm).filter(term => term !== ''))]
}

function spaceTag(spaceId: string): string {
  return `tfsp_${createHash('sha256').update(spaceId).digest('hex').slice(0, 24)}`
}

function chunksOf<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size))
  return result
}

function roundScore(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function toInsight(row: DocRow, score: number): Insight {
  const insight: Insight = { id: row.insight_id, content: row.content, score: roundScore(score), matchedVia: 'local-fusion' }
  if (typeof row.category === 'string' && row.category !== '') insight.category = row.category
  if (typeof row.importance === 'number' && Number.isFinite(row.importance)) insight.importance = row.importance
  if (typeof row.created_at === 'string' && row.created_at !== '') insight.createdAt = row.created_at
  const tags = parseJsonList(row.tags_json)
  if (tags.length > 0) insight.tags = tags
  const entities = parseJsonList(row.entities_json)
  if (entities.length > 0) insight.entities = entities
  return insight
}

export class LocalFusionIndex {
  private db: NativeDatabase | undefined
  private readonly lastCheck = new Map<string, { at: number; statKey: string; fingerprint: string }>()
  private readonly now: () => number

  constructor(private readonly path: string, private readonly config: ResolvedLocalFusionConfig, now?: () => number) {
    this.now = now ?? (() => Date.now())
  }

  private database(): NativeDatabase {
    if (this.db !== undefined) return this.db
    const sqlite = loadNativeSqlite()
    if ('unavailable' in sqlite) throw new Error(sqlite.unavailable)
    mkdirSync(dirname(this.path), { recursive: true })
    // Validate ownership before opening read-write: a non-empty SQLite file that
    // does not carry our application_id is foreign and must never be touched.
    if (existsSync(this.path) && statSync(this.path).size > 0) {
      const reader = new sqlite.ctor(this.path, { readOnly: true })
      try {
        const row = reader.prepare('PRAGMA application_id').get() as Record<string, unknown> | undefined
        const owner = Number(row?.application_id ?? 0)
        if (owner !== LOCAL_FUSION_APPLICATION_ID) {
          throw new Error(`local fusion sidecar belongs to another application (application_id=${owner})`)
        }
      } finally {
        reader.close()
      }
    }
    const db = new sqlite.ctor(this.path)
    try {
      db.exec('PRAGMA busy_timeout = 2000')
      db.exec(SIDECAR_SCHEMA)
      db.exec(`PRAGMA application_id = ${LOCAL_FUSION_APPLICATION_ID}`)
    } catch (error) {
      db.close()
      throw error
    }
    this.db = db
    return db
  }

  close(): void {
    try {
      this.db?.close()
    } catch {
      // Closing an already broken handle is not recoverable.
    }
    this.db = undefined
  }

  /** Incrementally refresh the sidecar for each space; per-space failures are reported, not thrown. */
  syncSpaces(spaces: readonly LocalFusionSpaceRef[]): LocalFusionSyncReport {
    const synced: string[] = []
    const failures: LocalFusionSyncReport['failures'] = []
    for (const space of spaces) {
      try {
        this.syncSpace(space)
        synced.push(space.id)
      } catch (error) {
        failures.push({ spaceId: space.id, reason: message(error) })
      }
    }
    return { synced, failures }
  }

  private syncSpace(space: LocalFusionSpaceRef): void {
    if (!existsSync(space.dbPath)) throw new Error(`database not found: ${space.dbPath}`)
    const now = this.now()
    const stat = statSync(space.dbPath)
    const statKey = `${stat.mtimeMs}:${stat.size}`
    const last = this.lastCheck.get(space.id)
    if (last !== undefined && now - last.at < this.config.syncIntervalMs && last.statKey === statKey) return
    const source = openNativeSnapshot(space.dbPath)
    try {
      const fingerprint = sourceFingerprint(source)
      if (last !== undefined && last.fingerprint === fingerprint) {
        this.lastCheck.set(space.id, { at: now, statKey, fingerprint })
        return
      }
      // Open/create the sidecar only after the source store proved readable, so a
      // non-SQLite or broken source never leaves a fresh sidecar file behind.
      const db = this.database()
      const existing = new Map<string, number | null>()
      for (const row of db.prepare('SELECT insight_id, updated_ms FROM doc WHERE space_id = ?').all(space.id) as Array<Record<string, unknown>>) {
        if (typeof row.insight_id === 'string') existing.set(row.insight_id, typeof row.updated_ms === 'number' ? row.updated_ms : null)
      }
      const activeIds = new Set<string>()
      const toFetch: string[] = []
      for (const row of source.prepare('SELECT id, updated_at FROM insights WHERE deleted_at IS NULL').all() as Array<Record<string, unknown>>) {
        if (typeof row.id !== 'string') continue
        activeIds.add(row.id)
        const updatedMs = timestampMs(row.updated_at)
        if (!existing.has(row.id) || existing.get(row.id) !== updatedMs) toFetch.push(row.id)
      }
      const removed = [...existing.keys()].filter(id => !activeIds.has(id))
      db.exec('BEGIN')
      try {
        for (const chunk of chunksOf(toFetch, FETCH_CHUNK)) {
          const placeholders = chunk.map(() => '?').join(', ')
          const rows = source.prepare(`SELECT id, content, category, importance, effective_importance, tags, entities, created_at, updated_at FROM insights WHERE deleted_at IS NULL AND id IN (${placeholders})`).all(...chunk) as SourceDocRow[]
          for (const row of rows) this.upsertDoc(db, space.id, row)
        }
        for (const insightId of removed) {
          const row = db.prepare('SELECT rowid FROM doc WHERE space_id = ? AND insight_id = ?').get(space.id, insightId) as Record<string, unknown> | undefined
          if (row === undefined) continue
          db.prepare('DELETE FROM doc_fts WHERE rowid = ?').run(Number(row.rowid))
          db.prepare('DELETE FROM doc_tag WHERE space_id = ? AND insight_id = ?').run(space.id, insightId)
          db.prepare('DELETE FROM doc_entity WHERE space_id = ? AND insight_id = ?').run(space.id, insightId)
          db.prepare('DELETE FROM doc WHERE rowid = ?').run(Number(row.rowid))
        }
        this.syncEdges(db, source, space.id, activeIds)
        db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          .run(`fingerprint:${space.id}`, fingerprint)
        db.exec('COMMIT')
      } catch (error) {
        try { db.exec('ROLLBACK') } catch { /* the transaction is already gone */ }
        throw error
      }
      this.lastCheck.set(space.id, { at: now, statKey, fingerprint })
    } finally {
      source.close()
    }
  }

  private upsertDoc(db: NativeDatabase, spaceId: string, row: SourceDocRow): void {
    if (typeof row.id !== 'string' || typeof row.content !== 'string') return
    const tags = parseJsonList(row.tags)
    const entities = parseJsonList(row.entities)
    const tokens = indexTokens([...tokenizeText(row.content), spaceTag(spaceId)])
    const values: Array<string | number | null> = [
      row.content,
      typeof row.category === 'string' ? row.category : null,
      typeof row.importance === 'number' ? row.importance : null,
      typeof row.effective_importance === 'number' ? row.effective_importance : null,
      timestampMs(row.created_at),
      timestampMs(row.updated_at),
      typeof row.created_at === 'string' ? row.created_at : null,
      JSON.stringify(tags),
      JSON.stringify(entities),
    ]
    const existing = db.prepare('SELECT rowid FROM doc WHERE space_id = ? AND insight_id = ?').get(spaceId, row.id) as Record<string, unknown> | undefined
    let rowid: number
    if (existing === undefined) {
      const inserted = db.prepare(`INSERT INTO doc (space_id, insight_id, content, category, importance, effective_importance, created_ms, updated_ms, created_at, tags_json, entities_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(spaceId, row.id, ...values)
      rowid = Number(inserted.lastInsertRowid)
    } else {
      rowid = Number(existing.rowid)
      db.prepare(`UPDATE doc SET content = ?, category = ?, importance = ?, effective_importance = ?, created_ms = ?, updated_ms = ?, created_at = ?, tags_json = ?, entities_json = ? WHERE rowid = ?`)
        .run(...values, rowid)
      db.prepare('DELETE FROM doc_fts WHERE rowid = ?').run(rowid)
    }
    db.prepare('INSERT INTO doc_fts (rowid, tokens) VALUES (?, ?)').run(rowid, tokens)
    this.replaceExactTerms(db, spaceId, row.id, 'doc_tag', normalizeList(tags))
    this.replaceExactTerms(db, spaceId, row.id, 'doc_entity', normalizeList(entities))
  }

  private replaceExactTerms(db: NativeDatabase, spaceId: string, insightId: string, table: 'doc_tag' | 'doc_entity', terms: readonly string[]): void {
    db.prepare(`DELETE FROM ${table} WHERE space_id = ? AND insight_id = ?`).run(spaceId, insightId)
    const insert = db.prepare(`INSERT OR IGNORE INTO ${table} (space_id, insight_id, term) VALUES (?, ?, ?)`)
    for (const term of terms) insert.run(spaceId, insightId, term)
  }

  private syncEdges(db: NativeDatabase, source: NativeDatabase, spaceId: string, activeIds: ReadonlySet<string>): void {
    db.prepare('DELETE FROM edge WHERE space_id = ?').run(spaceId)
    let rows: Array<Record<string, unknown>>
    try {
      rows = source.prepare('SELECT source_id, target_id, edge_type, weight FROM edges').all() as Array<Record<string, unknown>>
    } catch {
      return // A store without an edges table simply has no relation route.
    }
    const insert = db.prepare('INSERT OR REPLACE INTO edge (space_id, source_id, target_id, edge_type, weight) VALUES (?, ?, ?, ?, ?)')
    for (const row of rows) {
      if (typeof row.source_id !== 'string' || typeof row.target_id !== 'string' || typeof row.edge_type !== 'string') continue
      if (!activeIds.has(row.source_id) || !activeIds.has(row.target_id)) continue
      const weight = typeof row.weight === 'number' && Number.isFinite(row.weight) ? Math.max(0, Math.min(1, row.weight)) : 1
      insert.run(spaceId, row.source_id, row.target_id, row.edge_type, weight)
    }
  }

  /** Fused retrieval within one space. Throws only on sidecar/SQL failures. */
  searchSpace(spaceId: string, query: string, options: { limit: number; nowMs?: number }): LocalFusionSearchResult {
    const limit = Math.max(1, Math.min(50, options.limit))
    const pool = Math.min(MAX_POOL, Math.max(limit, limit * this.config.topK))
    const tokens = tokenizeText(query)
    const riskyTerms = extractRiskyTerms(query)
    const diagnostics = { spaceId, tokens: tokens.length, lexical: 0, exact: 0, relation: 0, time: 0, candidates: 0, topScore: 0 }
    if (tokens.length === 0 && riskyTerms.length === 0) return { hits: [], diagnostics }
    const db = this.database()

    // Route 1: FTS5 lexical — all-token AND first tier, then partial OR supplement.
    const andIds = tokens.length === 0 ? [] : this.ftsSearch(db, spaceId, matchAllQuery(tokens), pool)
    const anyIds = tokens.length === 0 ? [] : this.ftsSearch(db, spaceId, matchAnyQuery(tokens), pool)
    const andSet = new Set(andIds)
    const lexicalIds = [...andIds, ...anyIds.filter(id => !andSet.has(id))]
    diagnostics.lexical = lexicalIds.length

    // Route 2: tag / entity exact terms plus verbatim phrase / symbol-term occurrences.
    const exactIds = this.exactSearch(db, spaceId, query, pool)
    diagnostics.exact = exactIds.length

    // Route 3: one-hop relation diffusion from the strong lexical seeds.
    const seedIds = (andIds.length > 0 ? andIds : exactIds).slice(0, RELATION_SEEDS)
    const relation = this.relationSearch(db, spaceId, seedIds)
    const relationIds = relation.map(entry => entry.id)
    diagnostics.relation = relationIds.length

    // Route 4: time window. It only boosts candidates already reached lexically,
    // exactly or through a relation; time-only rows are allowed only for a pure
    // time query (e.g. `上周`) so unrelated low-score rows never pad the limit.
    const window = parseTimeWindow(query, options.nowMs ?? this.now())
    const baseIds = [...new Set([...lexicalIds, ...exactIds, ...relationIds])]
    const baseSet = new Set(baseIds)
    const pureTimeQuery = window !== undefined && stripTimeExpressions(query) === ''
    const rawTimeIds = window === undefined ? [] : this.timeSearch(db, spaceId, window.startMs, window.endMs, pool)
    const timeIds = pureTimeQuery ? rawTimeIds : rawTimeIds.filter(id => baseSet.has(id))
    diagnostics.time = timeIds.length

    const allIds = pureTimeQuery ? [...new Set([...baseIds, ...timeIds])] : baseIds
    diagnostics.candidates = allIds.length
    if (allIds.length === 0) return { hits: [], diagnostics }
    const rows = this.loadDocs(db, spaceId, allIds)
    if (rows.size === 0) return { hits: [], diagnostics }

    const { weights, rrfK, linkDiscount, importanceWeight, mmrThreshold } = this.config
    const weightTotal = weights.lexical + weights.exact + weights.relation + weights.time
    const maxRrf = weightTotal > 0 ? weightTotal / (rrfK + 1) : 1
    const relationWeight = new Map(relation.map(entry => [entry.id, entry.weight]))

    const scored: Array<{ id: string; rrf: number; score: number; routes: LocalFusionRoutes; row: DocRow; tokenSet: Set<string> }> = []
    for (const id of allIds) {
      const row = rows.get(id)
      if (row === undefined) continue
      const routes: LocalFusionRoutes = {}
      let rrf = 0
      const lexicalRank = lexicalIds.indexOf(id)
      if (lexicalRank >= 0) { routes.lexicalRank = lexicalRank + 1; rrf += weights.lexical / (rrfK + lexicalRank + 1) }
      const exactRank = exactIds.indexOf(id)
      if (exactRank >= 0) { routes.exactRank = exactRank + 1; rrf += weights.exact / (rrfK + exactRank + 1) }
      const relationRank = relationIds.indexOf(id)
      if (relationRank >= 0) {
        routes.relationRank = relationRank + 1
        rrf += weights.relation * linkDiscount * (relationWeight.get(id) ?? 1) / (rrfK + relationRank + 1)
      }
      const timeRank = timeIds.indexOf(id)
      if (timeRank >= 0) { routes.timeRank = timeRank + 1; rrf += weights.time / (rrfK + timeRank + 1) }
      if (rrf <= 0) continue
      const normalized = clamp01(rrf / maxRrf)
      const importance = typeof row.importance === 'number' && Number.isFinite(row.importance) ? row.importance : 3
      const boost = importanceWeight * clamp01(importance / 5)
      const score = clamp01(normalized + boost)
      scored.push({ id, rrf, score, routes, row, tokenSet: tokenSet(row.content) })
    }
    scored.sort((left, right) => right.score - left.score || right.rrf - left.rrf
      || (right.row.importance ?? 3) - (left.row.importance ?? 3) || (right.row.created_ms ?? 0) - (left.row.created_ms ?? 0))

    // MMR-style near-duplicate demotion: down-weight near copies of already-chosen rows,
    // then re-select by the adjusted score so both ordering and reported scores stay monotonic.
    const queryTokenSet = tokenSet(query)
    const queryExact = queryTokenSet.size > 0 && scored.some(entry => jaccard(entry.tokenSet, queryTokenSet) >= 1)
    const remaining = scored.map(entry => ({ entry, mmrScore: entry.score, demoted: false }))
    const ordered: typeof scored = []
    while (ordered.length < limit && remaining.length > 0) {
      let bestIndex = 0
      for (let index = 1; index < remaining.length; index += 1) {
        const candidate = remaining[index]!
        const best = remaining[bestIndex]!
        if (candidate.mmrScore > best.mmrScore
          || (candidate.mmrScore === best.mmrScore && candidate.entry.rrf > best.entry.rrf)) bestIndex = index
      }
      const chosen = remaining[bestIndex]!
      let maxSimilarity = 0
      for (const accepted of ordered) maxSimilarity = Math.max(maxSimilarity, jaccard(chosen.entry.tokenSet, accepted.tokenSet))
      // Only a verbatim / token-identical match is exempt from MMR demotion; a mere
      // substring/tag hit must not shield near-duplicate variants from being moved down.
      const exactStrong = queryExact && jaccard(chosen.entry.tokenSet, queryTokenSet) >= 1
      if (!exactStrong && !chosen.demoted && maxSimilarity > mmrThreshold) {
        // Similarity-proportional demotion once (a 0.9-similar copy keeps 10% weight), then re-select.
        chosen.mmrScore = chosen.mmrScore * Math.max(0.01, 1 - maxSimilarity)
        chosen.demoted = true
        continue
      }
      ordered.push({ ...chosen.entry, score: chosen.mmrScore })
      remaining.splice(bestIndex, 1)
    }
    const hits = ordered.map(entry => ({ insight: toInsight(entry.row, entry.score), score: roundScore(entry.score), routes: entry.routes }))
    diagnostics.topScore = hits[0]?.score ?? 0
    return { hits, diagnostics }
  }

  private ftsSearch(db: NativeDatabase, spaceId: string, match: string | undefined, limit: number): string[] {
    if (match === undefined) return []
    // A private space token is indexed alongside content tokens, so space filtering
    // and bm25 ordering both happen inside FTS5 before any doc lookup.
    const scoped = `${match} AND ${quoteFtsToken(spaceTag(spaceId))}`
    const rows = db.prepare(`SELECT rowid FROM doc_fts WHERE doc_fts MATCH ? ORDER BY bm25(doc_fts), rowid LIMIT ?`)
      .all(scoped, limit) as Array<Record<string, unknown>>
    const ids = rows.flatMap(row => typeof row.rowid === 'number' ? [row.rowid] : [])
    if (ids.length === 0) return []
    const byRowid = new Map<number, string>()
    for (const chunk of chunksOf(ids, FETCH_CHUNK)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const docs = db.prepare(`SELECT rowid, insight_id FROM doc WHERE rowid IN (${placeholders})`).all(...chunk) as Array<Record<string, unknown>>
      for (const doc of docs) if (typeof doc.rowid === 'number' && typeof doc.insight_id === 'string') byRowid.set(doc.rowid, doc.insight_id)
    }
    return ids.flatMap(rowid => {
      const id = byRowid.get(rowid)
      return id === undefined ? [] : [id]
    })
  }

  private exactSearch(db: NativeDatabase, spaceId: string, query: string, limit: number): string[] {
    const terms = extractExactTerms(query)
    const scores = new Map<string, number>()
    for (const term of terms) {
      for (const table of ['doc_tag', 'doc_entity'] as const) {
        const rows = db.prepare(`SELECT insight_id AS id FROM ${table} WHERE space_id = ? AND term = ? LIMIT ?`)
          .all(spaceId, term, limit) as Array<Record<string, unknown>>
        for (const row of rows) if (typeof row.id === 'string') scores.set(row.id, (scores.get(row.id) ?? 0) + 2)
      }
    }
    // Symbol-bearing terms (`C++`, `C#`) are matched verbatim and case-sensitively,
    // never through lowercased token or phrase paths.
    const riskyTerms = extractRiskyTerms(query)
    for (const term of riskyTerms) {
      const rows = db.prepare('SELECT insight_id AS id FROM doc WHERE space_id = ? AND instr(content, ?) > 0 LIMIT ?')
        .all(spaceId, term, limit) as Array<Record<string, unknown>>
      for (const row of rows) if (typeof row.id === 'string') scores.set(row.id, (scores.get(row.id) ?? 0) + 2)
    }
    const phrase = query.normalize('NFKC').trim().toLowerCase()
    if (riskyTerms.length === 0 && (phrase.length >= 2 || /^\p{Script=Han}$/u.test(phrase))) {
      const rows = db.prepare('SELECT insight_id AS id FROM doc WHERE space_id = ? AND instr(lower(content), ?) > 0 LIMIT ?')
        .all(spaceId, phrase, limit) as Array<Record<string, unknown>>
      for (const row of rows) if (typeof row.id === 'string') scores.set(row.id, (scores.get(row.id) ?? 0) + 1)
    }
    return [...scores.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, limit).map(([id]) => id)
  }

  private timeSearch(db: NativeDatabase, spaceId: string, startMs: number, endMs: number, limit: number): string[] {
    const rows = db.prepare('SELECT insight_id AS id FROM doc WHERE space_id = ? AND created_ms IS NOT NULL AND created_ms >= ? AND created_ms < ? ORDER BY created_ms DESC LIMIT ?')
      .all(spaceId, startMs, endMs, limit) as Array<Record<string, unknown>>
    return rows.flatMap(row => typeof row.id === 'string' ? [row.id] : [])
  }

  private relationSearch(db: NativeDatabase, spaceId: string, seedIds: readonly string[]): Array<{ id: string; weight: number }> {
    if (seedIds.length === 0) return []
    const placeholders = seedIds.map(() => '?').join(', ')
    const rows = db.prepare(`SELECT source_id, target_id, weight FROM edge WHERE space_id = ? AND (source_id IN (${placeholders}) OR target_id IN (${placeholders}))`)
      .all(spaceId, ...seedIds, ...seedIds) as Array<Record<string, unknown>>
    const seeds = new Set(seedIds)
    const weights = new Map<string, number>()
    for (const row of rows) {
      if (typeof row.source_id !== 'string' || typeof row.target_id !== 'string') continue
      const weight = typeof row.weight === 'number' && Number.isFinite(row.weight) ? row.weight : 1
      const sourceIsSeed = seeds.has(row.source_id)
      const targetIsSeed = seeds.has(row.target_id)
      if (sourceIsSeed && !targetIsSeed) weights.set(row.target_id, Math.max(weights.get(row.target_id) ?? 0, weight))
      if (targetIsSeed && !sourceIsSeed) weights.set(row.source_id, Math.max(weights.get(row.source_id) ?? 0, weight))
    }
    if (weights.size === 0) return []
    const present = new Set(this.loadDocIds(db, spaceId, [...weights.keys()]))
    return [...weights.entries()]
      .filter(([id]) => present.has(id))
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, MAX_POOL)
      .map(([id, weight]) => ({ id, weight }))
  }

  private loadDocIds(db: NativeDatabase, spaceId: string, ids: readonly string[]): string[] {
    const present: string[] = []
    for (const chunk of chunksOf(ids, FETCH_CHUNK)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = db.prepare(`SELECT insight_id AS id FROM doc WHERE space_id = ? AND insight_id IN (${placeholders})`).all(spaceId, ...chunk) as Array<Record<string, unknown>>
      for (const row of rows) if (typeof row.id === 'string') present.push(row.id)
    }
    return present
  }

  private loadDocs(db: NativeDatabase, spaceId: string, ids: readonly string[]): Map<string, DocRow> {
    const docs = new Map<string, DocRow>()
    for (const chunk of chunksOf(ids, FETCH_CHUNK)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = db.prepare(`SELECT rowid, insight_id, content, category, importance, effective_importance, created_ms, updated_ms, created_at, tags_json, entities_json
        FROM doc WHERE space_id = ? AND insight_id IN (${placeholders})`).all(spaceId, ...chunk) as unknown as DocRow[]
      for (const row of rows) docs.set(String(row.insight_id), row)
    }
    return docs
  }
}

function sourceFingerprint(source: NativeDatabase): string {
  const hasInsights = source.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = 'insights'").get() as Record<string, unknown> | undefined
  if (hasInsights === undefined) throw new Error('store has no insights table')
  const insights = source.prepare(`SELECT COUNT(*) AS total, COALESCE(MAX(rowid), 0) AS max_rowid,
    COALESCE(MAX(updated_at), '') AS max_updated, COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0) AS active,
    COALESCE(MAX(deleted_at), '') AS max_deleted FROM insights`).get() as Record<string, unknown>
  let edges = '0|'
  try {
    const row = source.prepare("SELECT COUNT(*) AS total, COALESCE(MAX(created_at), '') AS max_created FROM edges").get() as Record<string, unknown>
    edges = `${String(row.total)}|${String(row.max_created)}`
  } catch {
    // A store without edges keeps the doc fingerprint only.
  }
  return `${String(insights.total)}|${String(insights.max_rowid)}|${String(insights.max_updated)}|${String(insights.active)}|${String(insights.max_deleted)}|${edges}`
}

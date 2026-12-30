import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRetrieval } from '../src/config.ts'
import { LOCAL_FUSION_APPLICATION_ID, LocalFusionIndex } from '../src/local-fusion/index.ts'
import { extractRiskyTerms, tokenizeText } from '../src/local-fusion/tokenizer.ts'
import { LocalFusionWorker } from '../src/local-fusion/worker-client.ts'
import { sqlite, writeSpace } from './memory-space-db.ts'

const temporary: string[] = []
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function tempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-tingfeng-p2-r1-'))
  temporary.push(directory)
  return directory
}

function fusionConfig() {
  return resolveRetrieval({ localFusion: { syncIntervalMs: 0 } }).localFusion
}

function updateSource(dbPath: string, statement: string, ...params: Array<string | number | null>): void {
  if (sqlite === undefined) throw new Error('node:sqlite unavailable')
  const db = new sqlite.DatabaseSync(dbPath)
  try {
    db.prepare(statement).run(...params)
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    db.close()
  }
}

function fileDigest(path: string): string {
  const stat = statSync(path)
  return `${stat.size}:${stat.mtimeMs}:${createHash('sha256').update(readFileSync(path)).digest('hex')}`
}

describe('P2-R1 blocker regressions', () => {
  it('P2-R1-01 keeps C++/C# verbatim and case-sensitive, and matches a single Han character', () => {
    expect(tokenizeText('C++')).toEqual([])
    expect(tokenizeText('C#')).toEqual([])
    expect(extractRiskyTerms('用 C++ 与 C# 写代码')).toEqual(['C++', 'C#'])
    expect(tokenizeText('dsh-yuanji config.js')).toEqual(expect.arrayContaining(['dsh-yuanji', 'config.js']))

    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'cpp_upper', content: '使用 C++ 编译器处理模板。' },
        { id: 'cpp_lower', content: '代码里的小写 c++ 变量。' },
        { id: 'standalone_c', content: '热销 C 套餐 说明' },
        { id: 'han_doc', content: '冷库盘点流程' },
      ],
    })
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      index.syncSpaces([{ id: 'default', dbPath }])
      expect(index.searchSpace('default', 'C++', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['cpp_upper'])
      expect(index.searchSpace('default', 'C#', { limit: 10 }).hits).toEqual([])
      expect(index.searchSpace('default', '库', { limit: 10 }).hits.map(hit => hit.insight.id)).toContain('han_doc')
    } finally {
      index.close()
    }
  })

  it('P2-R1-02 matches tags and entities by whole element, never JSON substring', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [{ id: 'tag_doc', content: '完全无关正文', tags: '["sop2"]' }],
    })
    updateSource(dbPath, 'UPDATE insights SET entities = ? WHERE id = ?', '["门店sop"]', 'tag_doc')
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      index.syncSpaces([{ id: 'default', dbPath }])
      const tagSub = index.searchSpace('default', 'sop', { limit: 10 })
      expect(tagSub.diagnostics.exact).toBe(0)
      expect(tagSub.hits).toEqual([])
      const entitySub = index.searchSpace('default', '门店', { limit: 10 })
      expect(entitySub.diagnostics.exact).toBe(0)
      expect(entitySub.hits).toEqual([])
    } finally {
      index.close()
    }

    const exactDir = tempDir()
    const exactDb = join(exactDir, 'mnemon.db')
    writeSpace(exactDb, { insights: [{ id: 'tag_exact', content: '完全无关正文', tags: '["sop"]' }] })
    const exactIndex = new LocalFusionIndex(join(exactDir, 'sidecar.sqlite'), fusionConfig())
    try {
      exactIndex.syncSpaces([{ id: 'default', dbPath: exactDb }])
      const exact = exactIndex.searchSpace('default', 'sop', { limit: 10 })
      expect(exact.hits[0]?.insight.id).toBe('tag_exact')
      expect(exact.hits[0]?.routes.exactRank).toBeDefined()
    } finally {
      exactIndex.close()
    }
  })

  it('P2-R1-03 searches 5000 similar rows far below 100ms after index sync', async () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    const insights = Array.from({ length: 5000 }, (_, index) => ({
      id: `row-${index}`,
      content: `门店巡检复盘记录第${index}条：门店今日巡检并复盘问题 ${'补充说明'.repeat(index % 4)}`,
    }))
    writeSpace(dbPath, { insights })
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      const report = index.syncSpaces([{ id: 'default', dbPath }])
      expect(report).toEqual({ synced: ['default'], failures: [] })
      // Warm one query (opens SQLite statements), then measure representative searches.
      index.searchSpace('default', '门店 巡检 复盘', { limit: 10 })
      const durations: number[] = []
      for (let round = 0; round < 5; round += 1) {
        const started = performance.now()
        const found = index.searchSpace('default', '门店 巡检 复盘', { limit: 10 })
        durations.push(performance.now() - started)
        expect(found.hits.length).toBe(10)
      }
      durations.sort((left, right) => left - right)
      expect(durations[2]!).toBeLessThan(100)

      // The service path runs the same query in a worker thread: the main event loop keeps ticking.
      const worker = new LocalFusionWorker(join(directory, 'sidecar.sqlite'), fusionConfig())
      try {
        expect((await worker.syncSpaces([{ id: 'default', dbPath }])).synced).toEqual(['default'])
        let maxLag = 0
        let last = performance.now()
        const timer = setInterval(() => {
          const now = performance.now()
          maxLag = Math.max(maxLag, now - last - 5)
          last = now
        }, 5)
        const found = await worker.searchSpace('default', '门店 巡检 复盘', { limit: 10 })
        clearInterval(timer)
        expect(found.hits.length).toBe(10)
        expect(maxLag).toBeLessThan(200)
      } finally {
        worker.close()
      }
    } finally {
      index.close()
    }
  }, 60_000)

  it('P2-R1-04 uses contentless FTS and leaves no ghost hits after update or removal', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'doc-1', content: '阿尔法旧词记录', tags: '["旧标签"]', updatedAt: '2026-10-05T08:37:12Z' },
        { id: 'doc-2', content: '贝塔保留记录', updatedAt: '2026-10-05T08:37:12Z' },
      ],
    })
    const sidecar = join(directory, 'sidecar.sqlite')
    const index = new LocalFusionIndex(sidecar, fusionConfig())
    try {
      index.syncSpaces([{ id: 'default', dbPath }])
      const db = new sqlite!.DatabaseSync(sidecar, { readOnly: true })
      try {
        const schemaRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'doc_fts'").get() as Record<string, unknown>
        expect(String(schemaRow.sql)).toMatch(/content\s*=\s*''/u)
        expect(String(schemaRow.sql)).toMatch(/contentless_delete\s*=\s*1/u)
        // Contentless FTS stores no second copy of the tokens column.
        const stored = db.prepare('SELECT tokens FROM doc_fts LIMIT 1').get() as Record<string, unknown> | undefined
        expect(stored?.tokens ?? null).toBeNull()
      } finally {
        db.close()
      }
      expect(index.searchSpace('default', '阿尔法', { limit: 10 }).hits.map(hit => hit.insight.id)).toContain('doc-1')

      // Update content and tag: old tokens/tag must not ghost-match.
      updateSource(dbPath, 'UPDATE insights SET content = ?, tags = ?, updated_at = ? WHERE id = ?', '伽马新词记录', '["新标签"]', '2026-10-05T09:00:00Z', 'doc-1')
      index.syncSpaces([{ id: 'default', dbPath }])
      expect(index.searchSpace('default', '阿尔法', { limit: 10 }).hits).toEqual([])
      expect(index.searchSpace('default', '旧标签', { limit: 10 }).hits).toEqual([])
      expect(index.searchSpace('default', '伽马', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['doc-1'])
      expect(index.searchSpace('default', '新标签', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['doc-1'])

      // Soft-delete: every route must stop returning the row.
      updateSource(dbPath, 'UPDATE insights SET deleted_at = ? WHERE id = ?', '2026-10-05T10:00:00Z', 'doc-1')
      index.syncSpaces([{ id: 'default', dbPath }])
      expect(index.searchSpace('default', '伽马', { limit: 10 }).hits).toEqual([])
      expect(index.searchSpace('default', '新标签', { limit: 10 }).hits).toEqual([])
      expect(index.searchSpace('default', '贝塔', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['doc-2'])
    } finally {
      index.close()
    }
  })

  it('P2-R1-05 refuses a foreign sidecar database without changing its bytes or tables', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, { insights: [{ id: 'a1', content: '复盘纠偏记录' }] })
    const foreign = join(directory, 'foreign.sqlite')
    const db = new sqlite!.DatabaseSync(foreign)
    try {
      db.exec('PRAGMA application_id = 12345')
      db.exec('CREATE TABLE foreign_plugin_data (id INTEGER PRIMARY KEY, note TEXT)')
      db.prepare('INSERT INTO foreign_plugin_data (note) VALUES (?)').run('keep_me')
    } finally {
      db.close()
    }
    const before = fileDigest(foreign)
    const index = new LocalFusionIndex(foreign, fusionConfig())
    try {
      const report = index.syncSpaces([{ id: 'default', dbPath }])
      expect(report.synced).toEqual([])
      expect(report.failures[0]?.reason).toMatch(/application_id|another application/iu)
      expect(() => index.searchSpace('default', '复盘', { limit: 5 })).toThrow(/application_id|another application/iu)
      expect(fileDigest(foreign)).toBe(before)
      const check = new sqlite!.DatabaseSync(foreign, { readOnly: true })
      try {
        const owner = check.prepare('PRAGMA application_id').get() as Record<string, unknown>
        expect(Number(owner.application_id)).toBe(12345)
        const tables = (check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<Record<string, unknown>>).map(row => String(row.name))
        expect(tables).toEqual(['foreign_plugin_data'])
      } finally {
        check.close()
      }
    } finally {
      index.close()
    }

    const freshDir = tempDir()
    const freshSource = join(freshDir, 'mnemon.db')
    writeSpace(freshSource, { insights: [{ id: 'b1', content: '复盘纠偏记录' }] })
    const own = join(freshDir, 'own.sqlite')
    const ownIndex = new LocalFusionIndex(own, fusionConfig())
    try {
      expect(ownIndex.syncSpaces([{ id: 'default', dbPath: freshSource }]).synced).toEqual(['default'])
      expect(existsSync(own)).toBe(true)
      const check = new sqlite!.DatabaseSync(own, { readOnly: true })
      try {
        const row = check.prepare('PRAGMA application_id').get() as Record<string, unknown>
        expect(Number(row.application_id)).toBe(LOCAL_FUSION_APPLICATION_ID)
      } finally {
        check.close()
      }
    } finally {
      ownIndex.close()
    }
  })

  it('P2-R1-06 uses time only to boost keyword candidates, and allows pure-time queries', () => {
    const now = new Date(2026, 11, 30, 12, 0, 0).getTime()
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    const insights = [
      { id: 'relevant_old', content: '复盘 纠偏 案例总结', updatedAt: '2025-01-01T00:00:00Z' },
      ...Array.from({ length: 25 }, (_, index) => {
        const created = new Date(2026, 11, 22 + (index % 7), 12, 0, 0).toISOString()
        return { id: `week_${index}`, content: `门店日常巡检记录 编号${index}`, updatedAt: created }
      }),
    ]
    writeSpace(dbPath, { insights })
    // writeSpace sets created_at to a fixed October date; set explicit in-window timestamps.
    for (const item of insights) {
      updateSource(dbPath, 'UPDATE insights SET created_at = ?, updated_at = ?, tags = ?, entities = ? WHERE id = ?',
        item.updatedAt, item.updatedAt, '["时间测试"]', '[]', item.id)
    }
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig(), () => now)
    try {
      index.syncSpaces([{ id: 'default', dbPath }])
      const mixed = index.searchSpace('default', '上周 复盘', { limit: 10, nowMs: now })
      expect(mixed.hits.map(hit => hit.insight.id)).toEqual(['relevant_old'])
      expect(mixed.hits.every(hit => hit.routes.lexicalRank !== undefined || hit.routes.exactRank !== undefined
        || hit.routes.relationRank !== undefined)).toBe(true)
      expect(mixed.hits.some(hit => hit.routes.lexicalRank === undefined && hit.routes.exactRank === undefined
        && hit.routes.relationRank === undefined && hit.routes.timeRank !== undefined)).toBe(false)
      const withoutTime = index.searchSpace('default', '复盘', { limit: 10, nowMs: now })
      expect(withoutTime.hits.map(hit => hit.insight.id)).toEqual(['relevant_old'])

      const pureTime = index.searchSpace('default', '上周', { limit: 10, nowMs: now })
      expect(pureTime.hits.length).toBeGreaterThan(0)
      expect(pureTime.hits.every(hit => hit.routes.timeRank !== undefined)).toBe(true)
    } finally {
      index.close()
    }
  })
})

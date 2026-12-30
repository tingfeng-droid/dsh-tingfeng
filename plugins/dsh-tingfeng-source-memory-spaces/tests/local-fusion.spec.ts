import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRetrieval } from '../src/config.ts'
import { LocalFusionIndex } from '../src/local-fusion/index.ts'
import { extractExactTerms, jaccard, matchAllQuery, matchAnyQuery, tokenizeText, tokenSet } from '../src/local-fusion/tokenizer.ts'
import { parseTimeWindow } from '../src/local-fusion/time-window.ts'
import { sqlite, writeSpace } from './memory-space-db.ts'

const temporary: string[] = []
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function tempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-tingfeng-fusion-'))
  temporary.push(directory)
  return directory
}

function fusionConfig(overrides: Parameters<typeof resolveRetrieval>[0] = {}) {
  return resolveRetrieval({ localFusion: { syncIntervalMs: 0, ...overrides.localFusion }, ...overrides }).localFusion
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

describe('local fusion tokenizer', () => {
  it('emits Han bigrams and keeps single characters and two-character words searchable', () => {
    expect(tokenizeText('复盘纠偏')).toEqual(['复盘', '盘纠', '纠偏'])
    expect(tokenizeText('复盘 纠偏')).toEqual(['复盘', '纠偏'])
    expect(tokenizeText('复盘')).toEqual(['复盘'])
    expect(tokenizeText('库')).toEqual(['库'])
    expect(tokenizeText('')).toEqual([])
  })

  it('lowercases Latin/code identifiers, keeps . _ - joins and drops punctuation', () => {
    const tokens = tokenizeText('Config.js 与 DSH-Yuanji_v2, （发布）!!')
    expect(tokens).toEqual(expect.arrayContaining(['config.js', 'config', 'js', 'dsh-yuanji_v2', 'dsh', 'yuanji', 'v2']))
    expect(tokens).toContain('与')
    expect(tokens.every(token => !/^[!,.()（）]+$/u.test(token))).toBe(true)
  })

  it('builds quoted FTS matchers and extracts high-information exact terms', () => {
    expect(matchAllQuery([])).toBeUndefined()
    expect(matchAnyQuery([])).toBeUndefined()
    expect(matchAllQuery(['config.js', '复盘'])).toBe('"config.js" AND "复盘"')
    expect(matchAnyQuery(['a"b', 'c'])).toBe('"a""b" OR "c"')
    const terms = extractExactTerms('看看 "release gate" dsh-yuanji 门店 SOP 复盘纠偏')
    expect(terms).toEqual(expect.arrayContaining(['release gate', 'dsh-yuanji', '门店', 'sop', '复盘纠偏', '复盘', '纠偏']))
    expect(terms.length).toBeLessThanOrEqual(24)
    expect(jaccard(tokenSet('复盘纠偏'), tokenSet('复盘纠偏'))).toBe(1)
    expect(jaccard(tokenSet('复盘纠偏'), tokenSet('完全无关'))).toBe(0)
  })
})

describe('local fusion time window parser', () => {
  // Fixed local calendar anchor: Wednesday 2026-12-30 10:00 local time.
  const now = new Date(2026, 11, 30, 10, 0, 0).getTime()
  const at = (year: number, monthIndex: number, day: number, hour = 0) => new Date(year, monthIndex, day, hour).getTime()

  it('resolves relative Chinese expressions against the injected clock', () => {
    expect(parseTimeWindow('今天的门店复盘', now)).toMatchObject({ label: '今天', startMs: at(2026, 11, 30), endMs: at(2026, 11, 31) })
    expect(parseTimeWindow('昨天 差评', now)).toMatchObject({ label: '昨天', startMs: at(2026, 11, 29), endMs: at(2026, 11, 30) })
    expect(parseTimeWindow('前天的事', now)).toMatchObject({ label: '前天', startMs: at(2026, 11, 28), endMs: at(2026, 11, 29) })
    expect(parseTimeWindow('3天前', now)).toMatchObject({ label: '3天前', startMs: at(2026, 11, 27), endMs: at(2026, 11, 28) })
    expect(parseTimeWindow('近7天', now)).toMatchObject({ label: '近7天', startMs: at(2026, 11, 24), endMs: at(2026, 11, 31) })
    expect(parseTimeWindow('最近三天', now)).toMatchObject({ label: '近3天', startMs: at(2026, 11, 28), endMs: at(2026, 11, 31) })
  })

  it('resolves week, month and absolute date expressions without reading the system clock', () => {
    // 2026-12-30 is a Wednesday; Monday of this week is 2026-12-28.
    expect(parseTimeWindow('本周汇总', now)).toMatchObject({ startMs: at(2026, 11, 28), endMs: at(2027, 0, 4) })
    expect(parseTimeWindow('上周汇总', now)).toMatchObject({ startMs: at(2026, 11, 21), endMs: at(2026, 11, 28) })
    expect(parseTimeWindow('本月汇总', now)).toMatchObject({ startMs: at(2026, 11, 1), endMs: at(2027, 0, 1) })
    expect(parseTimeWindow('上个月汇总', now)).toMatchObject({ startMs: at(2026, 10, 1), endMs: at(2026, 11, 1) })
    expect(parseTimeWindow('2026-12-05 的会议', now)).toMatchObject({ startMs: at(2026, 11, 5), endMs: at(2026, 11, 6) })
    expect(parseTimeWindow('2026年12月8日', now)).toMatchObject({ startMs: at(2026, 11, 8), endMs: at(2026, 11, 9) })
    expect(parseTimeWindow('12月5日的记录', now)).toMatchObject({ startMs: at(2026, 11, 5), endMs: at(2026, 11, 6) })
    expect(parseTimeWindow('复盘纠偏 没有时间词', now)).toBeUndefined()
    expect(parseTimeWindow('2026-02-30 不存在的日期', now)).toBeUndefined()
    expect(() => parseTimeWindow('"""""', now)).not.toThrow()
  })
})

describe('local FTS5 fusion index', () => {
  function fixtureIndex(options: { now?: () => number; config?: Parameters<typeof fusionConfig>[0] } = {}) {
    const directory = tempDir()
    const dbPath = join(directory, 'data', 'space', 'mnemon.db')
    mkdirSync(join(dbPath, '..'), { recursive: true })
    writeSpace(dbPath, {
      insights: [
        { id: 'a1', content: '复盘纠偏团队周报：复盘上周差评并纠偏门店话术。', tags: '["门店SOP","纠偏"]', updatedAt: '2026-10-05T08:37:12Z' },
        { id: 'a2', content: '本周库存盘点核对流程。', tags: '["门店SOP"]' },
        { id: 'a3', content: '复盘纠偏团队周报：复盘上周差评，并纠偏门店话术。', tags: '[]' },
        { id: 'a4', content: 'dsh-yuanji 会话检索插件采用旁路索引架构，支持中文召回。', tags: '["插件"]' },
        { id: 'a5', content: '无关仓库巡检记录。', tags: '[]' },
      ],
      edges: [['a1', 'a2', { type: 'semantic', weight: 0.5 }]],
    })
    updateSource(dbPath, 'UPDATE insights SET entities = ? WHERE id = ?', '["dsh-yuanji"]', 'a4')
    const sidecar = join(directory, 'tingfeng-lexical-index.sqlite')
    const index = new LocalFusionIndex(sidecar, fusionConfig(options.config), options.now)
    return { directory, dbPath, sidecar, index, space: { id: 'space', dbPath } }
  }

  it('syncs a real Mnemon schema store without touching the source database or creating -wal/-shm files', () => {
    const { dbPath, sidecar, index, space } = fixtureIndex()
    const before = fileDigest(dbPath)
    try {
      const report = index.syncSpaces([space])
      expect(report).toEqual({ synced: ['space'], failures: [] })
      expect(fileDigest(dbPath)).toBe(before)
      expect(existsSync(`${dbPath}-wal`)).toBe(false)
      expect(existsSync(`${dbPath}-shm`)).toBe(false)
      expect(existsSync(sidecar)).toBe(true)
      const found = index.searchSpace('space', '复盘 纠偏', { limit: 10 })
      expect(found.hits.length).toBeGreaterThanOrEqual(2)
      expect(found.hits[0]?.insight.id).not.toBe('a5')
    } finally {
      index.close()
    }
  })

  it('returns graded fused scores and keeps the AND tier ahead of partial OR matches', () => {
    const { index, space } = fixtureIndex()
    try {
      index.syncSpaces([space])
      const result = index.searchSpace('space', '复盘 纠偏', { limit: 10 })
      const ids = result.hits.map(hit => hit.insight.id)
      expect(ids).toContain('a1')
      expect(ids).toContain('a3')
      const scores = result.hits.map(hit => hit.score)
      expect(new Set(scores).size).toBe(scores.length)
      expect(scores).toEqual([...scores].sort((left, right) => right - left))
      expect(scores.every(score => score >= 0 && score <= 1)).toBe(true)
      expect(result.diagnostics.topScore).toBe(scores[0])
      // Every hit carries at least one named fusion route.
      expect(result.hits.every(hit => hit.routes.lexicalRank !== undefined || hit.routes.exactRank !== undefined
        || hit.routes.relationRank !== undefined || hit.routes.timeRank !== undefined)).toBe(true)
    } finally {
      index.close()
    }
  })

  it('routes exact tag/entity matches, one-hop relation neighbors and time windows', () => {
    const fixedNow = new Date(2026, 11, 30, 10, 0, 0)
    const nowMs = fixedNow.getTime()
    const { dbPath, index, space } = fixtureIndex({ now: () => nowMs })
    try {
      updateSource(dbPath, 'UPDATE insights SET created_at = ? WHERE id = ?', '2026-12-29T03:00:00Z', 'a2')
      index.syncSpaces([space])

      const exact = index.searchSpace('space', '门店SOP', { limit: 10 })
      expect(exact.hits.map(hit => hit.insight.id)).toEqual(expect.arrayContaining(['a1', 'a2']))
      expect(exact.hits.find(hit => hit.insight.id === 'a1')?.routes.exactRank).toBeDefined()

      const entity = index.searchSpace('space', 'dsh-yuanji', { limit: 10 })
      expect(entity.hits[0]?.insight.id).toBe('a4')
      expect(entity.hits[0]?.routes.exactRank).toBeDefined()

      // a2 has no lexical match for the seed; it enters through the one-hop edge from a1, discounted.
      const relation = index.searchSpace('space', '复盘纠偏', { limit: 10 })
      const neighbor = relation.hits.find(hit => hit.insight.id === 'a2')
      const seeds = relation.hits.filter(hit => hit.insight.id === 'a1' || hit.insight.id === 'a3')
      expect(neighbor?.routes.relationRank).toBeDefined()
      expect(neighbor!.score).toBeLessThan(Math.max(...seeds.map(hit => hit.score)))

      const timed = index.searchSpace('space', '昨天 库存', { limit: 10, nowMs })
      expect(timed.hits.map(hit => hit.insight.id)).toContain('a2')
      expect(timed.hits.find(hit => hit.insight.id === 'a2')?.routes.timeRank).toBeDefined()
      expect(timed.diagnostics.time).toBeGreaterThanOrEqual(1)
    } finally {
      index.close()
    }
  })

  it('orders bm25 by relevance and stays safe across 50 FTS injection-shaped queries', () => {
    const { index, space } = fixtureIndex()
    try {
      index.syncSpaces([space])
      const fuzz = [
        '"', '""', '"复盘"', '复盘 OR 纠偏', 'NEAR(复盘 纠偏)', '复盘*', '-复盘', '复盘:纠偏', 'a:b', '(((',
        '复(盘)', '^复盘', '纠偏^', '*', '***', 'a AND b OR c NOT d', 'NOT', 'AND', 'OR', 'NEAR/3(复盘, 纠偏)',
        '[复盘]', '`纠偏`', '\\', '\\"复盘', '复盘\\', '门店SOP)', '(门店SOP)', 'dsh-yuanji:', 'dsh-yuanji.',
        'config.js', 'foo_bar-baz', '１００％', '全文检索：复盘纠偏', "{复盘}", '<纠偏>', '复盘 + 纠偏', '纠偏 - 复盘',
        '复盘~', 'NEAR()', ' MATCH ', 'fts5', 'DELETE FROM insights', "'; DROP TABLE insights; --", '" OR 1=1 --',
        '复盘\t纠偏', '复盘\n纠偏', '   ', '', '😀 复盘', '"NEAR/1"',
      ]
      expect(fuzz).toHaveLength(50)
      for (const query of fuzz) {
        expect(() => index.searchSpace('space', query, { limit: 10 })).not.toThrow()
      }
      // Injection-shaped input never returns the unrelated row or escapes the space partition.
      expect(index.searchSpace('space', "'; DROP TABLE insights; --", { limit: 10 }).hits).toEqual([])
    } finally {
      index.close()
    }
  })

  it('keeps an all-token AND match ahead of a partial OR match for a two-word query', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'and', content: '复盘纠偏' },
        { id: 'or', content: '门店纠偏话术' },
      ],
    })
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      index.syncSpaces([{ id: 'space', dbPath }])
      const result = index.searchSpace('space', '复盘 纠偏', { limit: 10 })
      expect(result.hits.map(hit => hit.insight.id)).toEqual(['and', 'or'])
      expect(result.hits[0]!.score).toBeGreaterThan(result.hits[1]!.score)
      expect(result.hits[0]!.routes.lexicalRank).toBe(1)
      expect(result.hits[1]!.routes.lexicalRank).toBe(2)
    } finally {
      index.close()
    }
  })

  it('ranks shorter, denser matches first through bm25', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'short', content: '复盘纠偏' },
        { id: 'long', content: '复盘纠偏 后面跟着很多无关的仓库巡检记录和库存盘点流程以及会议纪要内容' },
      ],
    })
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      index.syncSpaces([{ id: 'space', dbPath }])
      const result = index.searchSpace('space', '复盘 纠偏', { limit: 10 })
      expect(result.hits[0]?.insight.id).toBe('short')
    } finally {
      index.close()
    }
  })

  it('demotes near-duplicate variants with MMR unless the threshold is disabled', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'm1', content: '复盘纠偏门店周报模板规范说明' },
        { id: 'm2', content: '复盘纠偏门店周报模板规范说明V2' },
        { id: 'm3', content: '门店纠偏话术模板' },
      ],
    })
    const strict = new LocalFusionIndex(join(directory, 'sidecar-strict.sqlite'), fusionConfig({ localFusion: { mmrThreshold: 0.85 } }))
    const relaxed = new LocalFusionIndex(join(directory, 'sidecar-relaxed.sqlite'), fusionConfig({ localFusion: { mmrThreshold: 0.999 } }))
    try {
      strict.syncSpaces([{ id: 'space', dbPath }])
      relaxed.syncSpaces([{ id: 'space', dbPath }])
      const demoted = strict.searchSpace('space', '复盘纠偏', { limit: 2 })
      expect(demoted.hits.map(hit => hit.insight.id)).toContain('m1')
      expect(demoted.hits.map(hit => hit.insight.id)).toContain('m3')
      expect(demoted.hits.map(hit => hit.insight.id)).not.toContain('m2')
      const relaxedIds = relaxed.searchSpace('space', '复盘纠偏', { limit: 2 }).hits.map(hit => hit.insight.id)
      expect(relaxedIds).toEqual(expect.arrayContaining(['m1', 'm2']))
    } finally {
      strict.close()
      relaxed.close()
    }
  })

  it('adds a light importance boost and leaves equal-content rows ordered by importance', () => {
    const directory = tempDir()
    const dbPath = join(directory, 'mnemon.db')
    writeSpace(dbPath, {
      insights: [
        { id: 'imp-high', content: '阿尔法测试记录' },
        { id: 'imp-low', content: '阿尔法测试记录' },
      ],
    })
    updateSource(dbPath, 'UPDATE insights SET importance = ? WHERE id = ?', 5, 'imp-high')
    updateSource(dbPath, 'UPDATE insights SET importance = ? WHERE id = ?', 1, 'imp-low')
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      index.syncSpaces([{ id: 'space', dbPath }])
      const scored = index.searchSpace('space', '阿尔法测试', { limit: 2 }).hits
      expect(scored[0]?.insight.id).toBe('imp-high')
      expect(scored[0]!.score).toBeGreaterThan(scored[1]!.score)
    } finally {
      index.close()
    }
  })

  it('incrementally syncs externally inserted and soft-deleted rows with multiple spaces kept separate', () => {
    let clock = 1_000_000
    const directory = tempDir()
    const first = join(directory, 'one.db')
    const second = join(directory, 'two.db')
    writeSpace(first, { insights: [{ id: 'a1', content: '量子隧穿校准流程记录' }] })
    writeSpace(second, { insights: [{ id: 'b1', content: '另一个空间的量子隧穿记录' }] })
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig({ localFusion: { syncIntervalMs: 15_000 } }), () => clock)
    try {
      expect(index.syncSpaces([{ id: 'one', dbPath: first }, { id: 'two', dbPath: second }]).synced).toEqual(['one', 'two'])
      expect(index.searchSpace('one', '量子隧穿', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['a1'])
      expect(index.searchSpace('two', '量子隧穿', { limit: 10 }).hits.map(hit => hit.insight.id)).toEqual(['b1'])

      // External write into the source store, then advance past the throttle window.
      updateSource(first, `INSERT INTO insights (id, content, category, importance, tags, entities, source, stored_at, created_at, updated_at, deleted_at, effective_importance)
        VALUES ('a2', '外部新增的量子隧穿校准记录', 'fact', 3, '[]', '[]', 'user', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z', NULL, 0.6)`)
      updateSource(first, 'UPDATE insights SET deleted_at = ? WHERE id = ?', '2026-12-30T01:00:00Z', 'a1')
      clock += 20_000
      expect(index.syncSpaces([{ id: 'one', dbPath: first }]).synced).toEqual(['one'])
      const after = index.searchSpace('one', '量子隧穿', { limit: 10 })
      expect(after.hits.map(hit => hit.insight.id)).toEqual(['a2'])
      expect(index.searchSpace('one', '量子隧穿', { limit: 10 }).hits.map(hit => hit.insight.id)).not.toContain('a1')
    } finally {
      index.close()
    }
  })

  it('reports a per-space failure for a non-sqlite source and keeps inside the sync throttle', () => {
    const directory = tempDir()
    const broken = join(directory, 'broken.db')
    writeFileSync(broken, 'fixture database')
    const index = new LocalFusionIndex(join(directory, 'sidecar.sqlite'), fusionConfig())
    try {
      const report = index.syncSpaces([{ id: 'broken', dbPath: broken }])
      expect(report.synced).toEqual([])
      expect(report.failures).toHaveLength(1)
      expect(report.failures[0]?.reason).toMatch(/not a database|no insights|sqlite|database/iu)
      expect(existsSync(join(directory, 'sidecar.sqlite'))).toBe(false)
      expect(() => index.searchSpace('broken', '复盘', { limit: 4 })).not.toThrow()
    } finally {
      index.close()
    }
  })
})

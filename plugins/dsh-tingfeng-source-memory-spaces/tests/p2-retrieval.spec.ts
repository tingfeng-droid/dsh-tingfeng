import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MnemonNativeProvider } from 'dsh-tingfeng-provider-mnemon-native'
import { withMemoryStorageLock } from 'dsh-tingfeng/extension-sdk'
import type { MemorySpaceNativeRunner } from '../src/providers/adapter.ts'
import { resolveMemorySpacesConfig } from '../src/config.ts'
import { defaultBundledMnemonCommand, isMnemonExecutable } from '../src/native-cli.ts'
import { createRunner } from '../src/runner.ts'
import { MemoryProviderAdapterRegistry } from '../src/providers/registry.ts'
import type { ProcessRunner } from '../src/providers/process.ts'
import { MemorySpacesService } from '../src/service.ts'
import { catalog, createRegistry, installedCliStub } from './providers.ts'
import { sqlite, writeSpace } from './memory-space-db.ts'

const bundledLauncher = defaultBundledMnemonCommand({ platform: process.platform, isExecutable: isMnemonExecutable })
const temporary: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function tempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-tingfeng-p2-'))
  temporary.push(directory)
  return directory
}

function bodiesRegistry(dataDir: string, ids: readonly string[]): void {
  const at = '2026-10-05T08:37:12.218Z'
  writeFileSync(join(dataDir, 'data', '.dsh-memory-bodies.json'), JSON.stringify({
    version: 1,
    bodies: ids.map(id => ({ id, name: id[0]!.toUpperCase() + id.slice(1), description: '', active: true, createdAt: at, updatedAt: at })),
  }))
}

function nativeService(
  dataDir: string,
  processImpl: ProcessRunner,
  extra: Parameters<typeof resolveMemorySpacesConfig>[0] = {},
) {
  const config = resolveMemorySpacesConfig({
    cliPath: installedCliStub(), dataDir, store: 'work', defaultRecallLimit: 7, timeoutMs: 4321, ...extra,
  })
  const process = vi.fn<ProcessRunner>(processImpl)
  const runner = createRunner(config, process)
  const adapters = new MemoryProviderAdapterRegistry([{
    id: 'mnemon-native',
    create: (context: { nativeRunner: MemorySpaceNativeRunner; config: { defaultRecallLimit?: number } }) =>
      new MnemonNativeProvider(context.nativeRunner, { defaultRecallLimit: context.config.defaultRecallLimit ?? 10 }),
  }] as never)
  const service = new MemorySpacesService(runner, config, createRegistry(runner, true), undefined, adapters, catalog)
  return { service, process, runner, config }
}

describe('P2-B disabled embeddings never probe an embedding endpoint', () => {
  it('default-disabled service search makes zero HTTP requests and creates no vector sidecar files', async () => {
    let requests = 0
    const server = createServer((_request, response) => {
      requests += 1
      response.writeHead(500)
      response.end('unexpected embedding request')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    try {
      const dataDir = tempDir()
      mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
      bodiesRegistry(dataDir, ['work'])
      writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), {
        insights: [
          { id: 'm1', content: '门店复盘纠偏流程第一版，复盘执行标准。' },
          { id: 'm2', content: '门店复盘归档制度记录。' },
        ],
      })
      const { service } = nativeService(dataDir, async (_command, args) => ({
        stdout: args.includes('--version') ? 'mnemon version 0.2.13' : JSON.stringify({ results: [] }), stderr: '', exitCode: 0,
      }), {
        embedding: { enabled: false, model: '', endpoint: `http://127.0.0.1:${port}`, protocol: 'auto' },
      })
      const listFiles = (root: string): string[] => {
        const files: string[] = []
        const walk = (directory: string, prefix: string): void => {
          for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
            if (entry.isDirectory()) walk(join(directory, entry.name), relative)
            else files.push(relative)
          }
        }
        walk(root, '')
        return files.sort()
      }
      const before = listFiles(dataDir)
      try {
        const result = await service.search({ query: '门店 复盘', mode: 'smart', limit: 2, memoryBodyIds: ['work'] })
        expect(result.results.length).toBeGreaterThan(0)
        const after = listFiles(dataDir)
        // The sole permitted sidecar is P2's lexical local-fusion FTS index and its SQLite companions.
        const lexicalSidecar = (file: string): boolean =>
          /^tingfeng-lexical-index\.sqlite(?:-(?:wal|shm|journal))?$/u.test(file.slice(file.lastIndexOf('/') + 1))
        const added = after.filter(file => !before.includes(file))
        expect(added.every(lexicalSidecar)).toBe(true)
        expect(after.filter(file => !lexicalSidecar(file) && /(?:embed|vector|\.vec|faiss|hnsw)/iu.test(file))).toEqual([])
        expect(requests).toBe(0)
      } finally {
        await service.dispose()
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }, 30_000)

  it.skipIf(bundledLauncher === undefined)('makes zero HTTP requests with a real bundled CLI recall/search path', async () => {
    let requests = 0
    const server = createServer((_request, response) => {
      requests += 1
      response.writeHead(500)
      response.end('unexpected embedding probe')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    try {
      const dataDir = tempDir()
      mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
      const dbPath = join(dataDir, 'data', 'work', 'mnemon.db')
      writeSpace(dbPath, {
        insights: [
          { id: 'm1', content: '复盘纠偏门店周报：复盘上周差评并纠偏门店话术。' },
          { id: 'm2', content: '门店盘点流程核对清单。' },
        ],
      })
      // A hostile host environment points the CLI at our local server. With DSH embeddings disabled,
      // the runner must strip it and inject its own fail-fast endpoint.
      vi.stubEnv('MNEMON_EMBED_ENDPOINT', `http://127.0.0.1:${port}`)
      vi.stubEnv('MNEMON_EMBED_MODEL', 'nomic-embed-text')
      vi.stubEnv('MNEMON_EMBED_PROTOCOL', 'ollama')
      const config = resolveMemorySpacesConfig({
        cliPath: bundledLauncher!, dataDir, store: 'work', timeoutMs: 20_000, defaultRecallLimit: 5,
        embedding: { enabled: false, endpoint: `http://127.0.0.1:${port}`, model: 'nomic-embed-text' },
      })
      const runner = createRunner(config)
      const provider = new MnemonNativeProvider(runner, { defaultRecallLimit: 5 })
      const body = { id: 'work' } as never
      const smart = await provider.search(body, { query: '复盘 纠偏', mode: 'smart', inspect: true }, undefined)
      const keyword = await provider.search(body, { query: '门店', mode: 'keyword', inspect: true }, undefined)
      expect(smart.results.length).toBeGreaterThan(0)
      expect(keyword.results.length).toBeGreaterThan(0)
      expect(requests).toBe(0)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }, 60_000)
})

describe('P2-C readonly concurrency and exclusive write serialization', () => {
  function stubCli(directory: string, delayMs = 120): string {
    const packageDir = join(directory, 'node_modules', '@mnemon-dev', 'mnemon')
    mkdirSync(join(packageDir, 'bin'), { recursive: true })
    writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: '@mnemon-dev/mnemon', version: '0.2.10', bin: { mnemon: 'bin/mnemon.js' } }))
    writeFileSync(join(packageDir, 'bin', 'mnemon.js'), `const fs = require('node:fs');
const args = process.argv.slice(2);
let sub = '';
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--data-dir' || arg === '--store') { index += 1; continue; }
  if (arg.startsWith('-')) continue;
  sub = arg;
  break;
}
const record = phase => fs.appendFileSync(process.env.DSH_TEST_CLI_LOG, JSON.stringify({ phase, pid: process.pid, sub, args, ts: Date.now() }) + '\\n');
record('enter');
setTimeout(() => { record('exit'); process.stdout.write('{}'); process.exit(0); }, ${delayMs});`)
    const shim = join(directory, 'mnemon.cmd')
    writeFileSync(shim, '@echo off\r\nnode "%~dp0node_modules\\@mnemon-dev\\mnemon\\bin\\mnemon.js" %*\r\n')
    return shim
  }

  interface Event { phase: 'enter' | 'exit'; pid: number; sub: string; args: string[]; ts: number }

  function events(logPath: string): Event[] {
    return readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as Event)
  }

  function maxOverlap(intervals: Array<{ enter: number; exit: number }>): number {
    const points = intervals.flatMap(interval => [{ at: interval.enter, delta: 1 }, { at: interval.exit, delta: -1 }])
    points.sort((left, right) => left.at - right.at || left.delta - right.delta)
    let current = 0
    let maximum = 0
    for (const point of points) { current += point.delta; maximum = Math.max(maximum, current) }
    return maximum
  }

  function intervalsFor(list: readonly Event[], predicate: (event: Event) => boolean): Array<{ enter: number; exit: number }> {
    const entries = list.filter(event => event.phase === 'enter' && predicate(event))
    return entries.map(enter => {
      const exit = list.find(event => event.phase === 'exit' && event.pid === enter.pid)
      expect(exit).toBeDefined()
      return { enter: enter.ts, exit: exit!.ts }
    })
  }

  it('overlaps pure reads up to retrieval.maxConcurrentReads while writes and a migration-like command never overlap', async () => {
    const directory = tempDir()
    const logPath = join(directory, 'cli.log')
    process.env.DSH_TEST_CLI_LOG = logPath
    try {
      const config = resolveMemorySpacesConfig({
        cliPath: stubCli(directory), dataDir: directory, store: 'work',
        retrieval: { maxConcurrentReads: 4, localFusion: { enabled: false } },
      })
      const runner = createRunner(config)
      const writes = ['remember', 'forget', 'embed'].map((sub, index) =>
        runner.runText(sub === 'embed' ? ['embed', '--all'] : sub === 'forget' ? ['forget', `id-${index}`] : ['remember', 'write content']))
      const reads = Array.from({ length: 6 }, (_, index) => runner.runText(['recall', `query-${index}`, '--basic']))
      await Promise.all([...writes, ...reads])

      const list = events(logPath)
      const readIntervals = intervalsFor(list, event => event.sub === 'recall')
      const writeIntervals = intervalsFor(list, event => event.sub === 'remember' || event.sub === 'forget' || event.sub === 'embed')
      expect(readIntervals).toHaveLength(6)
      expect(writeIntervals).toHaveLength(3)
      const readConcurrency = maxOverlap(readIntervals)
      expect(readConcurrency).toBeGreaterThanOrEqual(2)
      expect(readConcurrency).toBeLessThanOrEqual(4)
      const sortedWrites = [...writeIntervals].sort((left, right) => left.enter - right.enter)
      for (let index = 1; index < sortedWrites.length; index += 1) {
        expect(sortedWrites[index]!.enter).toBeGreaterThanOrEqual(sortedWrites[index - 1]!.exit)
      }
      const enters = list.filter(event => event.phase === 'enter')
      for (const event of enters) {
        if (event.sub === 'recall') {
          expect(event.args).toContain('--readonly')
          expect(event.args.indexOf('--readonly')).toBeLessThan(event.args.indexOf('recall'))
        } else {
          expect(event.args).not.toContain('--readonly')
        }
      }
    } finally {
      delete process.env.DSH_TEST_CLI_LOG
    }
  }, 30_000)

  it('honors a lower configured read concurrency cap and makes writes wait for an external storage lock while reads proceed', async () => {
    const directory = tempDir()
    const logPath = join(directory, 'cli.log')
    process.env.DSH_TEST_CLI_LOG = logPath
    try {
      const config = resolveMemorySpacesConfig({
        cliPath: stubCli(directory, 80), dataDir: directory, store: 'work',
        retrieval: { maxConcurrentReads: 2, localFusion: { enabled: false } },
      })
      const runner = createRunner(config)
      await Promise.all(Array.from({ length: 6 }, (_, index) => runner.runText(['status'])))
      expect(maxOverlap(intervalsFor(events(logPath), event => event.sub === 'status'))).toBeLessThanOrEqual(2)

      let release!: () => void
      const gate = new Promise<void>(resolve => { release = resolve })
      const held = withMemoryStorageLock(runner.effectiveDataDir(), () => gate)
      const logBefore = events(logPath).length
      const write = runner.runText(['remember', 'waits for lock'])
      const read = runner.runText(['recall', 'runs during lock'])
      await read
      await new Promise(resolve => setTimeout(resolve, 100))
      const duringLock = events(logPath).slice(logBefore)
      expect(duringLock.some(event => event.sub === 'recall')).toBe(true)
      expect(duringLock.some(event => event.sub === 'remember')).toBe(false)
      release()
      await held
      await write
      const after = events(logPath).slice(logBefore)
      expect(after.some(event => event.sub === 'remember')).toBe(true)
      const writeEvent = after.find(event => event.sub === 'remember' && event.phase === 'enter')!
      const readExit = after.find(event => event.sub === 'recall' && event.phase === 'exit')!
      expect(writeEvent.ts).toBeGreaterThanOrEqual(readExit.ts)
    } finally {
      delete process.env.DSH_TEST_CLI_LOG
    }
  }, 30_000)
})

describe('P2-A/D/F/G service pipeline', () => {
  const cliJson = (payload: unknown): string => JSON.stringify(payload)

  it('fills the requested limit from graded fusion scores instead of clamping to four medium rows', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    const insights = Array.from({ length: 9 }, (_, index) => ({
      id: `m${index + 1}`,
      content: `复盘纠偏门店流程第${index + 1}版：复盘上周问题并纠偏门店执行标准${'补充说明'.repeat(index)}`,
    }))
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), { insights })
    const { service, process } = nativeService(dataDir, async (_command, args) => ({
      stdout: args.includes('--version') ? 'mnemon version 0.2.10' : cliJson({ results: [] }), stderr: '', exitCode: 0,
    }))
    try {
      const result = await service.search({ query: '复盘 纠偏', mode: 'smart', limit: 8, memoryBodyIds: ['work'] })
      expect(result.results.length).toBeGreaterThan(4)
      expect(result.results.length).toBeLessThanOrEqual(8)
      const scores = result.results.map(item => item.score ?? 0)
      expect(new Set(scores.map(score => score.toFixed(3))).size).toBeGreaterThan(1)
      expect(result.results.every(item => item.relevanceTier === 'high')).toBe(true)
      expect(result.results.every(item => item.normalizedScore === undefined || item.normalizedScore > 0)).toBe(true)
      expect(result.sources[0]?.status).toBe('ready')
      // The fusion path answered without a recall/search CLI call.
      expect(process.mock.calls.some(([, args]) => args.includes('recall') || args.includes('search'))).toBe(false)
    } finally {
      await service.dispose()
    }
  })

  it('falls back to CLI search with an explicit debug note when the sidecar source is not a database', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    writeFileSync(join(dataDir, 'data', 'work', 'mnemon.db'), 'fixture database')
    const cliRows = Array.from({ length: 8 }, (_, index) => ({ id: `c${index + 1}`, content: `门店流程记录 ${index + 1}`, category: 'fact', score: 0.3 }))
    const { service, process } = nativeService(dataDir, async (_command, args) => {
      if (args.includes('--version')) return { stdout: 'mnemon version 0.2.10', stderr: '', exitCode: 0 }
      if (args.includes('recall') || args.includes('search')) return { stdout: cliJson({ results: cliRows }), stderr: '', exitCode: 0 }
      return { stdout: '{}', stderr: '', exitCode: 0 }
    })
    try {
      const result = await service.search({ query: '门店 流程', mode: 'smart', limit: 8, memoryBodyIds: ['work'] })
      expect(result.results.length).toBeGreaterThan(4)
      expect(result.sources[0]?.hint).toMatch(/local fusion unavailable: .*fell back to CLI search/u)
      expect(process.mock.calls.some(([, args]) => args.includes('recall'))).toBe(true)
    } finally {
      await service.dispose()
    }
  })

  it('refuses a foreign local fusion database and falls back to CLI search with a note', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), { insights: [{ id: 'f1', content: '复盘纠偏记录' }] })
    const foreign = join(dataDir, 'foreign.sqlite')
    const db = new sqlite!.DatabaseSync(foreign)
    try {
      db.exec('PRAGMA application_id = 12345')
      db.exec('CREATE TABLE foreign_plugin_data (id INTEGER PRIMARY KEY, note TEXT)')
      db.prepare('INSERT INTO foreign_plugin_data (note) VALUES (?)').run('keep_me')
    } finally {
      db.close()
    }
    beforeEachFileDigest(foreign)
    const cliRows = [{ id: 'cli-1', content: '复盘纠偏 CLI 记录', category: 'fact', score: 0.8 }]
    const { service, process } = nativeService(dataDir, async (_command, args) => {
      if (args.includes('--version')) return { stdout: 'mnemon version 0.2.10', stderr: '', exitCode: 0 }
      if (args.includes('recall') || args.includes('search')) return { stdout: cliJson({ results: cliRows }), stderr: '', exitCode: 0 }
      return { stdout: '{}', stderr: '', exitCode: 0 }
    }, { retrieval: { localFusion: { dbPath: foreign, syncIntervalMs: 0 } } })
    try {
      const result = await service.search({ query: '复盘纠偏', mode: 'smart', limit: 5, memoryBodyIds: ['work'] })
      expect(result.results.map(item => item.id)).toContain('cli-1')
      expect(result.sources[0]?.hint).toMatch(/local fusion unavailable: .*application_id.*fell back to CLI search/u)
      expect(process.mock.calls.some(([, args]) => args.includes('recall'))).toBe(true)
    } finally {
      await service.dispose()
    }
    beforeEachFileDigestCheck(foreign)
  })

  it('scopes local fusion to the requested or active spaces only', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    mkdirSync(join(dataDir, 'data', 'notes'), { recursive: true })
    bodiesRegistry(dataDir, ['work', 'notes'])
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), {
      insights: [{ id: 'work-1', content: '复盘纠偏工作区记录' }],
    })
    writeSpace(join(dataDir, 'data', 'notes', 'mnemon.db'), {
      insights: [{ id: 'notes-1', content: '复盘纠偏笔记空间记录' }],
    })
    const { service } = nativeService(dataDir, async (_command, args) => ({
      stdout: args.includes('--version') ? 'mnemon version 0.2.10' : '{}', stderr: '', exitCode: 0,
    }))
    try {
      const scoped = await service.search({ query: '复盘纠偏', mode: 'smart', limit: 5, memoryBodyIds: ['work'] })
      expect(scoped.results.map(item => item.id)).toEqual(['work-1'])
      const all = await service.search({ query: '复盘纠偏', mode: 'smart', limit: 5 })
      expect(all.results.map(item => item.id).sort()).toEqual(['notes-1', 'work-1'])
    } finally {
      await service.dispose()
    }
  })

  it('hydrates brief candidate excerpts to full stored bodies before returning results', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    const full = `完整正文：${'复盘纠偏记录'.repeat(80)}——结尾标记FULL_END`
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), {
      insights: [{ id: 'full-1', content: full, updatedAt: '2026-10-05T08:37:12Z' }],
    })
    const { service, process } = nativeService(dataDir, async (_command, args) => {
      if (args.includes('--version')) return { stdout: 'mnemon version 0.2.10', stderr: '', exitCode: 0 }
      if (args.includes('--brief')) return { stdout: cliJson({ results: [{ id: 'full-1', excerpt: '很短摘要…', category: 'fact', score: 0.9 }] }), stderr: '', exitCode: 0 }
      return { stdout: '{}', stderr: '', exitCode: 0 }
    }, { retrieval: { briefExcerptChars: 120, localFusion: { enabled: false } } })
    try {
      const result = await service.search({ query: '复盘纠偏', mode: 'smart', category: 'fact', limit: 1, memoryBodyIds: ['work'] })
      expect(result.results).toHaveLength(1)
      expect(result.results[0]?.content).toBe(full)
      const briefCall = process.mock.calls.find(([, args]) => args.includes('--brief'))
      expect(briefCall?.[1]).toEqual(expect.arrayContaining(['--brief', '--excerpt-chars', '120']))
    } finally {
      await service.dispose()
    }
  })

  it('appends a concise yuanji_search suggestion when no result clears the configured confidence floor', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), {
      insights: [{ id: 'm1', content: '复盘纠偏门店周报' }],
    })
    const baseHandler: ProcessRunner = async (_command, args) => ({
      stdout: args.includes('--version') ? 'mnemon version 0.2.10' : cliJson({ results: [] }), stderr: '', exitCode: 0,
    })
    const empty = nativeService(dataDir, baseHandler, { retrieval: { yuanjiHintMinScore: 0.3 } })
    try {
      const none = await empty.service.search({ query: '银河系联邦贸易协议', mode: 'smart', limit: 5, memoryBodyIds: ['work'] })
      expect(none.results).toEqual([])
      expect(none.hint).toMatch(/冷库未找到高置信记录.*yuanji_search.*历史会话原文/u)
      expect(none.hint).toContain('银河系联邦贸易协议')
    } finally {
      await empty.service.dispose()
    }
    const lowFloor = nativeService(dataDir, baseHandler, { retrieval: { yuanjiHintMinScore: 0.99 } })
    try {
      const weak = await lowFloor.service.search({ query: '复盘纠偏', mode: 'smart', limit: 5, memoryBodyIds: ['work'] })
      expect(weak.results.length).toBeGreaterThan(0)
      expect(weak.hint).toMatch(/冷库未找到高置信记录（最高置信度 0\.\d+ < 阈值 0\.99）.*yuanji_search/u)
    } finally {
      await lowFloor.service.dispose()
    }
  })
})

describe('P2-E large-store exact deduplication stays targeted', () => {
  it('looks up only requested contents in a 5000-row store and never asks the CLI for the full store', async () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
    bodiesRegistry(dataDir, ['work'])
    const content = (index: number) => `合成门店记录第${index}条：${'复盘纠偏核对'.repeat(4)}-${index}`
    const insights = Array.from({ length: 5000 }, (_, index) => ({ id: `row-${index}`, content: content(index) }))
    writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), { insights })
    const { runner, process } = nativeService(dataDir, async (_command, args) => {
      if (args.includes('--version')) return { stdout: 'mnemon version 0.2.10', stderr: '', exitCode: 0 }
      throw new Error(`unexpected CLI call during exact dedupe: ${args.join(' ')}`)
    })
    const probe = [content(4321), content(4999), '完全不存在的内容-5000']
    const matches = await runner.exactContentMatches!('work', probe)
    expect([...matches.keys()]).toEqual([content(4321), content(4999)])
    const provider = new MnemonNativeProvider(runner, { defaultRecallLimit: 5 })
    const results = await provider.rememberMany({ id: 'work' } as never, [{ content: content(4321) }, { content: content(123) }])
    expect(results).toMatchObject([
      { action: 'skipped', id: 'row-4321', content: content(4321) },
      { action: 'skipped', id: 'row-123', content: content(123) },
    ])
    // No recall/full-store fallback ran; the exact lookup answered from the read-only snapshot.
    const cliCalls = process.mock.calls.map(([, args]) => args)
    expect(cliCalls.some(args => args.includes('recall') || args.includes('100000'))).toBe(false)
  }, 60_000)
  it('uses optional cloud embeddings only when enabled and configured, and falls back to local fusion order on failure', async () => {
    let requests = 0
    let fail = false
    const server = createServer((request, response) => {
      requests += 1
      const chunks: Buffer[] = []
      request.on('data', chunk => chunks.push(chunk as Buffer))
      request.on('end', () => {
        if (fail) {
          response.writeHead(503)
          response.end('down')
          return
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { input?: string[] }
        const vectors = (body.input ?? []).map(text => text === '门店 复盘' || text.includes('纠偏') ? [1, 0] : [0, 1])
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ data: vectors.map(embedding => ({ embedding })) }))
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    try {
      const dataDir = tempDir()
      mkdirSync(join(dataDir, 'data', 'work'), { recursive: true })
      bodiesRegistry(dataDir, ['work'])
      writeSpace(join(dataDir, 'data', 'work', 'mnemon.db'), {
        insights: [
          { id: 'm1', content: '门店复盘纠偏流程第一版，复盘执行标准。' },
          { id: 'm2', content: '门店复盘归档制度云端首选记录。' },
        ],
      })
      const { service } = nativeService(dataDir, async (_command, args) => ({
        stdout: args.includes('--version') ? 'mnemon version 0.2.13' : JSON.stringify({ results: [] }), stderr: '', exitCode: 0,
      }), {
        embedding: { enabled: true, endpoint: `http://127.0.0.1:${port}`, model: 'embed-test', protocol: 'openai', apiKey: 'sk-test-secret' },
      })
      try {
        const first = await service.search({ query: '门店 复盘', mode: 'smart', limit: 2, memoryBodyIds: ['work'] })
        expect(requests).toBeGreaterThan(0)
        // The cloud model prefers m1 even though its original local-fusion score is lower than m2's.
        expect(first.results[0]?.id).toBe('m1')
        expect(first.results[1]?.id).toBe('m2')
        fail = true
        const second = await service.search({ query: '门店 复盘', mode: 'smart', limit: 2, memoryBodyIds: ['work'] })
        expect(second.results.map(row => row.id)).toContain('m1')
        expect(second.results.map(row => row.id)).toContain('m2')
      } finally {
        await service.dispose()
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }, 30_000)
})

function beforeEachFileDigest(path: string): void {
  // Remember bytes via a module-local map so the foreign file can be checked after the search.
  digestBefore.set(path, statSync(path).size + ':' + statSync(path).mtimeMs + ':' + readFileSync(path).toString('base64'))
}
function beforeEachFileDigestCheck(path: string): void {
  const current = statSync(path).size + ':' + statSync(path).mtimeMs + ':' + readFileSync(path).toString('base64')
  expect(current).toBe(digestBefore.get(path))
}
const digestBefore = new Map<string, string>()

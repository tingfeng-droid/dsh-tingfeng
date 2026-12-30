import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findMnemonCommand, resolveMnemonInvocation } from 'dsh-tingfeng-source-memory-spaces/native-cli'
import { resolveConfig } from '../src/host/config.ts'
import { coldIndexSync } from '../src/host/plugin.ts'
import { lookupHandle } from '../src/host/handle-lookup.ts'
import { ShortIdStore } from '../src/host/short-ids.ts'

const cleanups: Array<() => unknown> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })

function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** Raw default command, deliberately not pre-resolved, as tools.ts / plugin.ts pass it. */
function bundledCommand(home: string): string {
  const command = findMnemonCommand({}, { env: {}, home })
  expect(command).toBeTruthy()
  return command!
}

function seed(dataDir: string, command: string, content: string): string {
  const invocation = resolveMnemonInvocation(command, ['--data-dir', dataDir, 'remember', content])
  const out = execFileSync(invocation.command, invocation.args, {
    encoding: 'utf8', timeout: 20_000, env: { ...process.env, ...invocation.env }, windowsHide: true,
  })
  const parsed = JSON.parse(out) as { id?: string }
  expect(parsed.id).toBeTruthy()
  return parsed.id!
}

describe('P1-01 bundled CLI callers resolve platform binaries (raw command under a temp dataDir)', () => {
  it('lookupHandle recalls a freshly written default entry by its Z001 handle', { timeout: 60_000 }, () => {
    const dataDir = tmp('p101-lookup-data-')
    const home = tmp('p101-lookup-home-')
    const command = bundledCommand(home)
    const content = 'P1-01 短号精确探测：鲜椒小炒 2026-12-30'
    const id = seed(dataDir, command, content)

    const store = new ShortIdStore({ prefix: 'Z', digits: 3, directory: join(tmp('p101-lookup-handles-'), 'handles') })
    const assigned = store.assign(id, 'default', 'P1-01 短号精确探测')
    expect(assigned.handle).toBe('Z001')

    const hit = lookupHandle(assigned.handle, store, { command, dataDir, timeoutMs: 20_000 })
    expect(hit).toBeDefined()
    expect(hit?.id).toBe(id)
    expect(hit?.content).toContain(content)
  })

  it('coldIndexSync collect reads the bundled CLI and writes the index with assigned handles', { timeout: 60_000 }, async () => {
    const dataDir = tmp('p101-index-data-')
    const home = tmp('p101-index-home-')
    const command = bundledCommand(home)
    expect(command).toContain('mnemon')
    const content = 'P1-01 冷索引探测：门店盘点 2026-12-30\n摘要：冷库索引回归内容包含门店盘点与库存核对'
    const id = seed(dataDir, command, content)
    const targetPath = join(tmp('p101-index-out-'), 'INDEX.md')
    const config = resolveConfig({ indexSync: { enabled: true, targetPath } })
    writeFileSync(targetPath, `# Index\n${config.indexSync.beginMarker}\n${config.indexSync.endMarker}\n`)
    const shortIds = new ShortIdStore({ prefix: 'Z', digits: 3, directory: join(tmp('p101-index-handles-'), 'handles') })

    const sync = coldIndexSync(config, dataDir, {} as never, {} as never, shortIds)
    expect(sync).toBeDefined()
    const run = await sync!.flush()
    expect(run).toBeDefined()
    expect(run!.entries).toBeGreaterThanOrEqual(1)
    expect(shortIds.handles().get(id)).toBe('Z001')
    expect(readFileSync(targetPath, 'utf8')).toContain('P1-01 冷索引探测')
    sync!.dispose()
  })
})
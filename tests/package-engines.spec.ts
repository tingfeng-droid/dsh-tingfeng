import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Config, resolveConfig } from '../src/host/config.ts'

const require = createRequire(import.meta.url)
const { satisfies } = require('semver') as { satisfies: (version: string, range: string, options?: { includePrerelease?: boolean }) => boolean }
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>
const rootManifest = readJson(join(root, 'package.json'))
const pluginDirs = ['dsh-tingfeng-provider-mnemon-native', 'dsh-tingfeng-source-documents', 'dsh-tingfeng-source-memory-spaces', 'dsh-tingfeng-source-runtime', 'dsh-tingfeng-source-skills', 'dsh-tingfeng-strategy-default-three-tier']

describe('3.0.0 package metadata and runtime gates', () => {
  it('pins all 7 official packages to 3.0.0 in manifests and the pnpm lockfile', () => {
    expect(rootManifest.version).toBe('3.0.0')
    const allNames = new Set(['dsh-tingfeng', ...pluginDirs])
    for (const dir of pluginDirs) {
      const manifest = readJson(join(root, 'plugins', dir, 'package.json'))
      expect(manifest.name).toBe(dir)
      expect(manifest.version).toBe('3.0.0')
      expect(manifest.engines.node).toBe('>=22.13.0')
      for (const section of ['dependencies', 'devDependencies', 'peerDependencies']) {
        for (const [key, value] of Object.entries(manifest[section] ?? {})) {
          if (typeof value === 'string' && allNames.has(key) && value !== '*' && value !== 'workspace:*') {
            expect(value, `${dir} ${section}.${key}`).toContain('3.0.0')
          }
        }
      }
    }
    for (const dir of pluginDirs) {
      expect(rootManifest.dependencies?.[dir] ?? rootManifest.devDependencies?.[dir]).toBe('3.0.0')
    }
    const pnpmLock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')
    expect(pnpmLock).not.toMatch(/dsh-tingfeng(?:-[\w-]+)?@2\.1\./u)
  })

  it('admits DSH 0.3/0.4+ and rejects DSH 0.2 under includePrerelease', () => {
    const range = rootManifest.engines.dsh as string
    expect(range).toBe('>=0.3.0')
    for (const version of ['0.3.0', '0.4.0-rc.2', '0.4.1-alpha.1', '0.5.0', '0.4.0-alpha.1']) {
      expect(satisfies(version, range, { includePrerelease: true }), version).toBe(true)
    }
    for (const version of ['0.2.1', '0.2.0', '0.2.1-rc.1']) {
      expect(satisfies(version, range, { includePrerelease: true }), version).toBe(false)
    }
    // npm's default semver rules do NOT satisfy prereleases with '>=0.3.0', and upstream
    // publishes 0.3/0.4 as rc/alpha tags (latest = 0.4.0-rc.2). Keep engines.dsh at '>=0.3.0'
    // (the DSH gate passes includePrerelease: true) and widen only npm peers so a normal
    // `npm install dsh-tingfeng` resolves published prerelease builds without ETARGET.
    const peerRange = rootManifest.peerDependencies['@deepseek-ai/dsh-app-boot'] as string
    expect(peerRange).toBe('>=0.3.0-rc.1 || >=0.4.0-alpha.1')
    expect(rootManifest.peerDependencies['@deepseek-ai/dsh-typert-protocol']).toBe(peerRange)
    for (const version of ['0.3.0-rc.5', '0.3.0', '0.4.0-alpha.1', '0.4.0-rc.2']) {
      expect(satisfies(version, peerRange), `npm default semver ${version}`).toBe(true)
    }
    for (const version of ['0.2.1-rc.1', '0.2.1']) {
      expect(satisfies(version, peerRange), `npm default semver rejects ${version}`).toBe(false)
    }
    expect(rootManifest.engines.node).toBe('>=22.13.0')
  })

  it('defaults indexSync debounce to 60000 and preserves explicit 300000', () => {
    const parsedDefault = Config({} as never) as { indexSync: { debounceMs: number } }
    expect(parsedDefault.indexSync.debounceMs).toBe(60_000)
    // A partial block that sets another indexSync field still gets the schema default.
    const partial = Config({ indexSync: { enabled: true } } as never) as { indexSync: { enabled: boolean; debounceMs: number } }
    expect(partial.indexSync.enabled).toBe(true)
    expect(partial.indexSync.debounceMs).toBe(60_000)
    expect(resolveConfig({}).indexSync.debounceMs).toBe(60_000)
    expect(resolveConfig({}).embedding.enabled).toBe(false)
    const explicit = resolveConfig({ indexSync: { debounceMs: 300_000 } } as never)
    expect(explicit.indexSync.debounceMs).toBe(300_000)
  })
})

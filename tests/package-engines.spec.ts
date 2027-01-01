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

describe('3.0.1 package metadata and runtime gates', () => {
  it('pins all 7 official packages to 3.0.1 in manifests and the pnpm lockfile', () => {
    expect(rootManifest.version).toBe('3.0.1')
    const allNames = new Set(['dsh-tingfeng', ...pluginDirs])
    for (const dir of pluginDirs) {
      const manifest = readJson(join(root, 'plugins', dir, 'package.json'))
      expect(manifest.name).toBe(dir)
      expect(manifest.version).toBe('3.0.1')
      expect(manifest.engines.node).toBe('>=22.13.0')
      for (const section of ['dependencies', 'devDependencies', 'peerDependencies']) {
        for (const [key, value] of Object.entries(manifest[section] ?? {})) {
          if (typeof value === 'string' && allNames.has(key) && value !== '*' && value !== 'workspace:*') {
            expect(value, `${dir} ${section}.${key}`).toContain('3.0.1')
          }
        }
      }
    }
    for (const dir of pluginDirs) {
      expect(rootManifest.dependencies?.[dir] ?? rootManifest.devDependencies?.[dir]).toBe('3.0.1')
    }
    const pnpmLock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')
    expect(pnpmLock).not.toMatch(/dsh-tingfeng(?:-[\w-]+)?@2\.1\./u)
  })

  it('admits DSH 0.3 prereleases (rc.2 etc.) and 0.4, rejects DSH 0.2 and 0.5', () => {
    const range = rootManifest.engines.dsh as string
    expect(range).toBe('>=0.3.0-rc.1 <0.5.0-0')
    // DSH's own evaluatePluginCompatibility always uses includePrerelease: true.
    for (const version of ['0.3.0-rc.2', '0.3.0-rc.5', '0.3.0', '0.4.0-alpha.1', '0.4.0-rc.2', '0.4.1-alpha.1']) {
      expect(satisfies(version, range, { includePrerelease: true }), version).toBe(true)
    }
    for (const version of ['0.2.1-rc.1', '0.2.1', '0.5.0-alpha.1', '0.5.0']) {
      expect(satisfies(version, range, { includePrerelease: true }), version).toBe(false)
    }
    // Peers are consumed by npm's strict semver at install time: `>=0.3.0-rc.1 <0.5.0-0`
    // alone does not match 0.4 prereleases there because a prerelease is only admitted
    // by a comparator on the same [major, minor, patch] tuple. The extra segments keep
    // the same host set as engines.dsh (checked with includePrerelease) without
    // excluding the 0.4 prerelease line from npm installs.
    const peer = '>=0.3.0-rc.1 <0.5.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0'
    expect(rootManifest.peerDependencies['@deepseek-ai/dsh-app-boot']).toBe(peer)
    expect(rootManifest.peerDependencies['@deepseek-ai/dsh-typert-protocol']).toBe(peer)
    for (const version of ['0.3.0-rc.2', '0.3.0', '0.4.0-alpha.1', '0.4.0-rc.2', '0.4.0', '0.4.1-alpha.1']) {
      expect(satisfies(version, peer), version).toBe(true)
    }
    for (const version of ['0.2.1', '0.5.0-alpha.1', '0.5.0']) {
      expect(satisfies(version, peer), version).toBe(false)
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

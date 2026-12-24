import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { memoryPlugin as documents } from 'dsh-tingfeng-source-documents'
import { memoryPlugin as spaces } from 'dsh-tingfeng-source-memory-spaces'
import { NATIVE_PROVIDER_ID } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { memoryPlugin as runtime } from 'dsh-tingfeng-source-runtime'
import { memoryPlugin as skills } from 'dsh-tingfeng-source-skills'
import { memoryPlugin as capture } from 'dsh-tingfeng-strategy-auto-capture'
import { memoryPlugin as threeTier } from 'dsh-tingfeng-strategy-default-three-tier'
import { memoryPlugin as general } from 'dsh-tingfeng-strategy-general'
import { memoryPlugin as light } from 'dsh-tingfeng-strategy-light-context'
import { memoryPlugin as scoped } from 'dsh-tingfeng-strategy-scoped'
import { STARTER_COMPONENT_ROWS, STARTER_ENHANCEMENT_PACKAGES, STARTER_SELF_REGISTERING_PACKAGES } from '../src/host/starter-components.ts'
import type { MemoryPluginEntryView } from '../src/host/view-protocol.ts'
import { isShipped } from '../src/client/component-copy.ts'

// Every shipped component row: memory Sources, the two main Strategies, the
// enhancements, and the Skills manager. The Skills manager is a Tools
// component: it is listed on the composition page and switchable, but it is
// deliberately not a memory Source and contributes nothing to a Model View.
const components = [runtime, documents, spaces, threeTier, general, capture, light, scoped, skills]
const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')) as Record<string, unknown>

describe('component package metadata', () => {
  // DSH names a package's rows from its locale files; the board names them from the declaration.
  it.each(components.map(plugin => [plugin.packageName, plugin] as const))('%s shows DSH the name and description it declares', (packageName, plugin) => {
    for (const [file, language] of [['en', 'en'], ['zh', 'zh-CN']] as const) {
      expect(read(`plugins/${packageName}/locale/${file}.json`)).toEqual({ meta: { title: plugin.label?.[language], description: plugin.description?.[language] } })
    }
    const manifest = read(`plugins/${packageName}/package.json`) as { exports: Record<string, unknown>; files: string[] }
    expect(manifest.exports['./locale/*.json']).toBe('./locale/*.json')
    expect(manifest.files).toContain('locale')
  })

  it('gives every component row the Starter declares a page of its own', () => {
    // Row ids and module names in the bundle patch, for the rows that name a memory component.
    // Normalized so a CRLF checkout still matches the `\n` the patterns below spell.
    const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    const rows = [...patch.matchAll(/- id: ([\w-]+)\n\s+name: (dsh-tingfeng-(?:source|strategy)-[\w-]+)/gu)]
    expect(rows.map(row => ({ rowId: row[1], packageName: row[2] }))).toEqual(STARTER_COMPONENT_ROWS)
    expect(rows.map(row => row[2]).sort()).toEqual(components.map(plugin => plugin.packageName).sort())
    // The Tools component is not a memory Source: no Source role, no Source capability.
    expect(skills.roles).toEqual(['tools'])
    expect(skills.provides.map(capability => capability.id)).toEqual(['tools.skills'])
  })

  it('names exactly the components package.json pins', () => {
    const { dependencies } = read('package.json') as { dependencies: Record<string, string> }
    const pinned = Object.entries(dependencies).filter(([name]) => /^dsh-tingfeng-(?:source|strategy)-/u.test(name))
    expect(pinned.map(([name]) => name).sort()).toEqual(STARTER_COMPONENT_ROWS.map(row => row.packageName).sort())
    // Every component is pinned exactly — never a range. A `file:` pin is the
    // repository's own embedding form: `nestedPackageDirectories` in
    // scripts/release.mjs packs those paths into the Starter tarball, so they are
    // released as exact versions rather than resolved from a Registry range.
    // Rejecting `file:` here asserted the pre-embedding layout instead.
    for (const [name, version] of pinned) {
      expect(version, name).toMatch(/^(?:file:|(?:\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$))/u)
      expect(version, name).not.toMatch(/^[\^~]/u)
    }
  })

  it('tells a shipped component from an installed one by the Starter rows', () => {
    for (const { packageName } of STARTER_COMPONENT_ROWS) expect(isShipped({ packageName } as MemoryPluginEntryView), packageName).toBe(true)
    for (const packageName of ['dsh-tingfeng-strategy-focus', 'dsh-tingfeng-provider-mem0', 'dsh-tingfeng']) {
      expect(isShipped({ packageName } as MemoryPluginEntryView), packageName).toBe(false)
    }
  })

  it('names the shipped enhancements and the packages whose own bundle patch registers their row', () => {
    const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    const enhancements = components.filter(plugin => (plugin.roles as readonly string[]).includes('strategy-extension')).map(plugin => plugin.packageName)
    expect([...STARTER_ENHANCEMENT_PACKAGES].sort()).toEqual(enhancements.sort())
    // Each ships switched off in the Starter's own patch.
    for (const name of STARTER_ENHANCEMENT_PACKAGES) expect(patch, name).toMatch(new RegExp(`name: ${name}\n\\s+disabled: true\n`, 'u'))
    const withOwnPatch = STARTER_COMPONENT_ROWS.map(row => row.packageName)
      .filter(name => (read(`plugins/${name}/package.json`) as { dsh?: { bundle?: { patch?: string } } }).dsh?.bundle?.patch !== undefined)
    expect([...STARTER_SELF_REGISTERING_PACKAGES].sort()).toEqual(withOwnPatch.sort())
  })

  it('installs Mnemon Native under the id Memory Spaces knows it by', () => {
    const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    expect(patch).toMatch(new RegExp(`- use: dsh-tingfeng-provider-mnemon-native\n\\s+instanceId: ${NATIVE_PROVIDER_ID}\n`, 'u'))
  })
})

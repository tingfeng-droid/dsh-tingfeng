import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as p0 from 'dsh-tingfeng-provider-mnemon-native'
import { MemoryProviderCatalog } from '../src/providers/catalog.ts'
import { MemoryProviderAdapterRegistry } from '../src/providers/registry.ts'
import { MemorySpaceRegistry } from '../src/memory-spaces.ts'
import { MemorySpacesService } from '../src/service.ts'

/** Explicit integration-test assembly; production has no built-in Provider map. */
export const modules = [p0]
export const descriptors = modules.map(module => module.descriptor)
export const providerEntries = modules.map(module => ({ instanceId: module.descriptor.id, module: module.default, config: undefined }))
export const catalog = new MemoryProviderCatalog(descriptors)
export function adapterRegistry() {
  return new MemoryProviderAdapterRegistry([{
    id: 'mnemon-native',
    scoreSemantics: { kind: 'provider-native' as const },
    create: () => ({ id: 'mnemon-native', scoreSemantics: { kind: 'provider-native' }, status: async () => ({ healthy: true }) }),
  }] as never)
}
export function createRegistry(
  runner: ConstructorParameters<typeof MemorySpaceRegistry>[0],
  enabled = true,
  now?: ConstructorParameters<typeof MemorySpaceRegistry>[2],
  providers = catalog,
) { return new MemorySpaceRegistry(runner, enabled, now, providers) }
export function createService(
  runner: ConstructorParameters<typeof MemorySpacesService>[0],
  config: ConstructorParameters<typeof MemorySpacesService>[1],
  bodies?: MemorySpaceRegistry,
  quality?: ConstructorParameters<typeof MemorySpacesService>[3],
  adapters = adapterRegistry(),
  providers = catalog,
) { return new MemorySpacesService(runner, config, bodies ?? createRegistry(runner), quality, adapters, providers) }
/** An executable stub so the runner sees an installed Mnemon CLI; tests fake the process it would start. */
export function installedCliStub(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'mnemon-cli-stub-')), process.platform === 'win32' ? 'mnemon.exe' : 'mnemon')
  writeFileSync(path, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  return path
}

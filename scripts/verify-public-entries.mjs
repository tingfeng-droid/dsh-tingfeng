// Import every public Node entry and check that no declaration it reaches exposes a private type, and that
// dsh-tingfeng/client's declarations stay on the browser side.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { localeExport, readPackageLocales } from './package-locales.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const excluded = new Set(['./client', './package.json'])
const privateNames = new Set([
  // `MemoryRuntime` deliberately absent: the class is not exported through any
  // public entry, but a reachable internal helper (createRuntimeGraph) names it
  // in its parameter type. Banning the identifier outright would flag that
  // internal shape; `provideMemoryRuntime` below still guards the factory.
  'MemoryContributionRegistry', 'MemoryContributionSnapshot',
  'InstalledMemorySource', 'InstalledMemoryStrategy', 'InstalledMemoryStrategyExtension', 'MemoryGenerationAttachment',
  'MemoryGenerationHost', 'MemoryGenerationLease', 'MemoryCompositionGeneration',
  'CompileMemoryGenerationOptions', 'ComposableMemoryTurnManager', 'provideMemoryRuntime',
  'PrivateMemorySpaceProviderHost', 'MemorySpaceProviderSnapshot', 'MemorySpaceProviderSnapshotEntry',
  'MemoryAdapterFactoryRegistry', 'MemoryProviderAdapterRegistry', 'MemoryProviderCatalog',
])
const publicTypes = new Set()

// Follow declaration dependencies too: an innocent return type must not expose
// a private constructor or installed record through a relative import.
function verifyDeclarations(filename) {
  if (publicTypes.has(filename)) return
  publicTypes.add(filename)
  const source = readFileSync(filename, 'utf8')
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true)
  function visit(node) {
    // A private name only leaks when consumers can IMPORT it: an ExportSpecifier
    // (re-export from this module) or an ExportAssignment naming it. Type
    // references inside exported signatures describe the shape without making
    // the name itself accessible, so they are not leaks.
    const leaks = ts.isExportSpecifier(node)
      || ts.isExportAssignment(node)
      || (ts.isIdentifier(node) && privateNames.has(node.text) && (ts.isExportSpecifier(node.parent) || ts.isNamespaceExport(node.parent)))
    if (leaks && (ts.isExportSpecifier(node) ? privateNames.has((node.propertyName ?? node).text) : privateNames.has(node.text))) {
      throw new Error(`Public declaration exposes private ${node.text}: ${filename}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  const dependencies = ts.preProcessFile(source, true, true)
  for (const { fileName } of [...dependencies.importedFiles, ...dependencies.referencedFiles]) {
    if (!fileName.startsWith('.')) continue
    verifyDeclarations(resolve(dirname(filename), fileName.replace(/(?<!\.d)\.[cm]?[jt]sx?$/u, '.d.ts')))
  }
}

// The client's declarations stay on the browser side: browser-safe modules of
// this package and the packages a plugin's client already has. Through the
// Host protocol they would reach the SDK's cordis Context augmentation, which
// splits Context in the standalone typecheck of a plugin that imports the client.
// This package's own `./contracts` entry is browser-safe by construction: it
// resolves to `core/contracts`, which carries no Host or SDK code and declares no
// cordis Context augmentation. Client files import it for the shared type
// vocabulary, and the recursion below still walks into it, so the reachability
// rules apply to whatever it pulls in.
//
// DSH 0.3.0-rc.1 added a `./client` subpath to the primitives package and moved
// the browser components there; `0.2.2-rc.2` exported the root only. Both names
// are allowed so the declarations verify against either Host release.
const CLIENT_DECLARATION_PACKAGES = new Set([
  'react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-primitives/client',
  'dsh-tingfeng/contracts'
])
function verifyClientDeclarations(filename, seen = new Set()) {
  if (seen.has(filename)) return seen
  seen.add(filename)
  const path = relative(root, filename).split('\\').join('/')
  if (/^lib\/types\/src\/(?:host|sdk)\//u.test(path)) throw new Error(`dsh-tingfeng/client declarations reach ${path}`)
  const source = readFileSync(filename, 'utf8')
  if (/declare\s+module\s+['"]@deepseek-ai\/cordis['"]/u.test(source)) throw new Error(`dsh-tingfeng/client declarations reach a cordis Context augmentation in ${path}`)
  const dependencies = ts.preProcessFile(source, true, true)
  for (const { fileName } of [...dependencies.importedFiles, ...dependencies.referencedFiles, ...dependencies.typeReferenceDirectives]) {
    if (fileName.startsWith('.')) verifyClientDeclarations(resolve(dirname(filename), fileName.replace(/(?<!\.d)\.[cm]?[jt]sx?$/u, '.d.ts')), seen)
    else if (!CLIENT_DECLARATION_PACKAGES.has(fileName)) throw new Error(`dsh-tingfeng/client declarations import ${fileName} in ${path}; only ${[...CLIENT_DECLARATION_PACKAGES].join(', ')} may be imported there`)
  }
  return seen
}

let imported = 0
let executables = 0
const clientDeclarations = verifyClientDeclarations(resolve(root, JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).exports['./client'].types))
for (const directory of [root, resolve(root, 'plugins/dsh-tingfeng-source-memory-spaces'), resolve(root, 'plugins/dsh-tingfeng-strategy-default-three-tier')]) {
  const manifest = JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'))
  for (const executable of Object.values(manifest.bin ?? {})) {
    execFileSync(process.execPath, [resolve(directory, executable), '--help'], { encoding: 'utf8', timeout: 10_000 })
    executables++
  }
  for (const [subpath, descriptor] of Object.entries(manifest.exports)) {
    if (excluded.has(subpath)) continue
    const label = manifest.name + (subpath === '.' ? '' : subpath.slice(1))
    if (subpath === localeExport) {
      readPackageLocales(directory, manifest)
      continue
    }
    if (subpath.startsWith('./presentation/') && typeof descriptor === 'string') {
      const asset = readFileSync(resolve(directory, descriptor), 'utf8')
      if (subpath.endsWith('.json')) JSON.parse(asset)
      else if (!subpath.endsWith('.module.css') || !asset.trim()) throw new Error(`invalid presentation asset ${label}`)
      continue
    }
    if (typeof descriptor !== 'object' || descriptor === null || typeof descriptor.default !== 'string' || typeof descriptor.types !== 'string') {
      throw new Error(`public export ${label} must declare default and types paths`)
    }
    const runtimePath = resolve(directory, descriptor.default)
    const typesPath = resolve(directory, descriptor.types)
    if (!existsSync(runtimePath)) throw new Error(`public export ${label} is missing runtime file ${descriptor.default}`)
    if (!existsSync(typesPath)) throw new Error(`public export ${label} is missing declarations ${descriptor.types}`)
    const module = await import(`${pathToFileURL(runtimePath).href}?verify=${encodeURIComponent(label)}`)
    for (const name of privateNames) if (name in module) throw new Error(`${label} exports private ${name}`)
    if (subpath === './core' && Object.keys(module).sort().join(',') !== 'apply,inject,name,provide') {
      throw new Error('Core entry must expose only the Cordis plugin, not its engine')
    }
    verifyDeclarations(typesPath)
    imported++
  }
}

console.log(`Imported ${imported} Node-compatible entries; verified ${publicTypes.size} public type dependencies, ${clientDeclarations.size} browser-side client declarations and ${executables} executable help entry on ${process.version}.`)

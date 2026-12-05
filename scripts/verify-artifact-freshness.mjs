// Compare every shipped lib/ byte in a packed artifact with the output of the
// clean source build. Version numbers and registry integrity cannot detect a
// stale build: both the old and newly rebuilt package can be internally valid.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

async function outputHashes(directory, prefix = '') {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const name = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...await outputHashes(path, name))
    else if (entry.isFile()) files.push({ path: name, sha256: createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return files.sort((left, right) => left.path.localeCompare(right.path, 'en'))
}

export async function snapshotReleaseOutputs(packages) {
  const outputs = []
  for (const item of packages) {
    const files = await outputHashes(join(item.directory, 'lib'))
    assert(files.length > 0, `${item.manifest.name}: clean build produced no lib/ files`)
    outputs.push({ name: item.manifest.name, files })
  }
  return outputs
}

async function packedLibHashes(filename, prefix) {
  const { stdout } = await execute('tar', ['-tzf', filename])
  const paths = stdout.split(/\r?\n/u).filter(path => path.startsWith(`${prefix}lib/`) && !path.endsWith('/')).sort()
  assert(paths.length > 0, `${filename}: packed artifact has no ${prefix}lib/ files`)
  const files = []
  for (const path of paths) {
    const { stdout: bytes } = await execute('tar', ['-xOzf', filename, path], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 })
    files.push({ path: path.slice(`${prefix}lib/`.length), sha256: createHash('sha256').update(bytes).digest('hex') })
  }
  return files
}

export async function assertPackedArtifactFreshness(artifacts, outputs, buildOutputs = []) {
  const outputsByName = new Map(outputs.map(item => [item.name, item]))
  for (const artifact of artifacts) {
    const output = outputsByName.get(artifact.name)
    assert(output, `Freshness snapshot is missing ${artifact.name}`)
    const checks = [{ prefix: 'package/', expected: output.files }]
    // The Starter embeds each plugin's lib/ under its own directory. Comparing
    // only package/lib/ would miss exactly the stale sibling builds seen in 0.12.15.
    if (artifact.name === 'dsh-tingfeng') {
      const embedded = buildOutputs.filter(item => item.name !== artifact.name)
      assert(embedded.length > 0, 'Starter freshness requires clean plugin build snapshots')
      for (const output of embedded) checks.push({ prefix: `package/plugins/${output.name}/`, expected: output.files })
    }
    for (const { prefix, expected } of checks) {
      const actual = await packedLibHashes(artifact.filename, prefix)
      const expectedMap = new Map(expected.map(file => [file.path, file.sha256]))
      const actualMap = new Map(actual.map(file => [file.path, file.sha256]))
      const changed = [...new Set([...expectedMap.keys(), ...actualMap.keys()])]
        .filter(path => expectedMap.get(path) !== actualMap.get(path)).sort()
      assert.equal(changed.length, 0,
        `${artifact.name}: ${prefix} differs from the clean source build: ${changed.join(', ')}`)
    }
  }
}


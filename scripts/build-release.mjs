// Rebuild every package that can enter a release. `lib/` is ignored by git, so a
// frozen revision alone cannot prove that the bytes being packed are current.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, readdir, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageManagerCommand } from './package-manager.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function readReleaseDirectories(directory = root) {
  const names = (await readdir(join(directory, 'plugins'), { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && entry.name.startsWith('dsh-tingfeng-'))
    .map(entry => entry.name).sort()
  return [directory, ...names.map(name => join(directory, 'plugins', name))]
}

export async function buildReleasePackages(directory = root, {
  concurrency = 4,
  run = (command, args, cwd, label) => new Promise((fulfill, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('error', reject)
    child.on('close', code => code === 0 ? fulfill(output) : reject(new Error(`${label} failed (${code}):\n${output.slice(-16_000)}`)))
  }),
} = {}) {
  assert(Number.isSafeInteger(concurrency) && concurrency > 0, 'Build concurrency must be a positive integer')
  const directories = await readReleaseDirectories(directory)
  // Do not let a previous build survive as a fallback input. Missing build
  // outputs are an error, not an invitation to pack whatever is on disk.
  for (const packageDirectory of directories) {
    const output = join(packageDirectory, 'lib')
    try { await access(output); await rm(output, { recursive: true, force: true }) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  // The documented release command is `node scripts/release.mjs --pack`, which
  // has no npm_execpath. Use pnpm there; package-manager scripts retain their
  // own package manager (including standalone native pnpm installations).
  const manager = process.env.npm_execpath ? packageManagerCommand() : { command: 'pnpm', args: [] }
  const { command, args } = manager
  // The Starter's client build consumes sibling presentation and client entries.
  // Build it first, then all independently packed plugins, as verify:plugins does.
  await run(command, [...args, 'run', 'build'], directory, 'build dsh-tingfeng')
  const pending = directories.slice(1)
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, async () => {
    while (pending.length > 0) {
      const packageDirectory = pending.shift()
      await run(command, [...args, 'run', 'build'], packageDirectory, `build ${packageDirectory}`)
    }
  }))
  return directories
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildReleasePackages()
  console.log('Rebuilt the Starter and all release plugins from the current source.')
}

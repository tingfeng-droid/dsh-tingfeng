import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cache = path.join(root, 'node_modules', '.cache')
const ready = path.join(cache, 'dsh-tingfeng-root-build.ready')
const lock = path.join(cache, 'dsh-tingfeng-root-build.lock')
const declaration = path.join(root, 'lib', 'types', 'src', 'index.d.ts')
const ensure = process.argv.includes('--ensure')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function newestInputMtime() {
  let latest = 0
  const visit = (target) => {
    let stat
    try { stat = fs.statSync(target) } catch { return }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target)) visit(path.join(target, entry))
    } else if (stat.mtimeMs > latest) latest = stat.mtimeMs
  }
  visit(path.join(root, 'src'))
  for (const name of ['package.json', 'tsconfig.json', 'tsconfig.types.json', 'tsdown.config.ts', 'scripts/link-bundle-declarations.mjs']) {
    visit(path.join(root, name))
  }
  return latest
}

function isFresh() {
  try {
    if (!fs.existsSync(declaration) || !fs.existsSync(ready)) return false
    return fs.statSync(ready).mtimeMs >= newestInputMtime()
  } catch { return false }
}

async function acquire() {
  fs.mkdirSync(cache, { recursive: true })
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'))
      return
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 10 * 60 * 1000) { fs.unlinkSync(lock); continue }
      } catch {}
      await sleep(150)
    }
  }
}
function release() { try { fs.unlinkSync(lock) } catch {} }
function runStep(args) {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env })
  return r.status ?? 1
}

let code = 0
await acquire()
try {
  if (!(ensure && isFresh())) {
    try { fs.unlinkSync(ready) } catch {}
    code = runStep([path.join(root, 'node_modules', 'tsdown', 'dist', 'run.mjs')])
    if (code === 0) code = runStep([path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.types.json'])
    if (code === 0) code = runStep([path.join(root, 'scripts', 'link-bundle-declarations.mjs')])
    if (code === 0) {
      fs.mkdirSync(cache, { recursive: true })
      fs.writeFileSync(ready, new Date().toISOString() + '\n')
    }
  }
} finally { release() }
if (code !== 0) process.exit(code)

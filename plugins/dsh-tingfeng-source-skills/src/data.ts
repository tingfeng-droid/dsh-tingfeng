import { existsSync, lstatSync, readFileSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { gunzipSync, inflateRawSync } from 'node:zlib'
import { parseSkill, setFrontmatterKey, repairSkillFrontmatter, withInvocation, withPreservedSwitchBytes } from './frontmatter.ts'

export type Gateway = (url: string, signal?: AbortSignal) => Promise<{ ok: boolean; status: number; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer>; headers?: { get(key: string): string | null } }>
export interface Package { path: string; data: Buffer }
export interface MarketItem { id: string; name: string; description: string; repository: string; path: string; ref: string; source: string; tags: string[] }
export interface SkillRow {
  key: string
  name: string
  description: string
  root: string
  rootPath: string
  path: string
  layout: 'bundle' | 'flat'
  hash: string
  content: string
  bytes: number
  modifiedAt: string
  invocation: { modelInvocable: boolean; userInvocable: boolean }
  resources: number
  blocked?: string
  linked?: boolean
  linkTarget?: string
  readOnly?: boolean
  large?: boolean
  whenToUse?: string
  shadowedBy?: string
  workspace?: string
}

/** DSH's filesystem skill providers, in the rank order the Host uses: project roots first, then custom, then user roots. */
export const ROOTS = ['project-dsh', 'project-agents', 'custom', 'user-dsh', 'user-agents'] as const
export type Root = typeof ROOTS[number]
/** The roots this manager can write to. `custom` roots come from another component's config and stay read-only here. */
export const WRITABLE_ROOTS = ['project-dsh', 'project-agents', 'user-dsh', 'user-agents'] as const
export type WritableRoot = typeof WRITABLE_ROOTS[number]
/** Directories skipped by supporting-file traversal, backup and preview (ephemeral dependencies and bytecode caches). */
export const IGNORED_DIRECTORIES: ReadonlySet<string> = new Set(['node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv'])
/** Host-side state never edited or packaged through this manager. */
export const PRIVATE_STATE_DIRECTORY = '.dsh-tingfeng-skill-state'

export const MAX_SKILL_BYTES = 64 * 1024
export const MAX_RESOURCE_BYTES = 4 * 1024 * 1024
export const MAX_BUNDLE_BYTES = 16 * 1024 * 1024
export const MAX_BUNDLE_FILES = 1024
export const PACKAGE_LIMITS = Object.freeze({ files: 300, bytes: 12 * 1024 * 1024, file: 4 * 1024 * 1024 })

const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
const bad = (s: string) => s.includes('\0') || /^[a-z]:/iu.test(s) || s.startsWith('/') || s.split('/').some(p => p === '..' || p === '.' || !p)

/** A safe relative path inside a skill folder: forward slashes, no `.`/`..`, no absolute path or drive letter. */
export function safeArchivePath(raw: string): string | undefined {
  if (typeof raw !== 'string') return undefined
  const s = raw.replaceAll('\\', '/').replace(/^(?:\.\/)+/u, '')
  if (!s || bad(s)) return undefined
  return s
}

/** A relative path that is safe and not inside a dependency/cache or host-state directory. */
export function editableResourcePath(raw: string): string | undefined {
  const s = safeArchivePath(raw)
  if (s === undefined || s === 'SKILL.md') return undefined
  if (s.split('/').some(segment => IGNORED_DIRECTORIES.has(segment) || segment === PRIVATE_STATE_DIRECTORY)) return undefined
  return s
}

/** Bound-check a downloaded package: relative paths only, no dependencies or host state, ≤300 files, ≤12 MiB in total. */
export function readPackage(files: Package[], limits: { count?: number; total?: number; file?: number } = {}): Package[] {
  const fileLimit = limits.count ?? PACKAGE_LIMITS.files
  const totalLimit = limits.total ?? PACKAGE_LIMITS.bytes
  const singleLimit = limits.file ?? PACKAGE_LIMITS.file
  if (!Array.isArray(files)) throw new Error('Invalid package file list')
  if (files.length > fileLimit) throw new Error(`技能包最多 ${fileLimit} 个文件（当前 ${files.length} 个）`)
  let total = 0
  const seen = new Set<string>()
  const result: Package[] = []
  for (const f of files) {
    if (!f || typeof f.path !== 'string' || !Buffer.isBuffer(f.data)) throw new Error('Invalid archive file')
    const p = safeArchivePath(f.path)
    if (!p) throw new Error('技能包里有不安全的路径（绝对路径、盘符或 ..）：' + String(f.path).slice(0, 120))
    const k = p.normalize('NFC').toLowerCase()
    if (seen.has(k)) throw new Error('技能包里有重复的文件路径：' + p.slice(0, 120))
    seen.add(k)
    if (p.startsWith('__MACOSX/') || p.endsWith('/.DS_Store')) continue
    if (p.split('/').some(x => IGNORED_DIRECTORIES.has(x) || x === PRIVATE_STATE_DIRECTORY)) throw new Error('技能包里包含依赖、缓存或版本控制目录：' + p.slice(0, 120))
    if (f.data.length > singleLimit) throw new Error(`单个文件最大 ${Math.floor(singleLimit / (1024 * 1024))} MiB：${p.slice(0, 120)}`)
    total += f.data.length
    if (total > totalLimit) throw new Error(`技能包总大小超过 ${Math.floor(totalLimit / (1024 * 1024))} MiB 上限`)
    result.push({ path: p, data: Buffer.from(f.data) })
  }
  return result
}

function oct(b: Buffer, start: number, len: number): number {
  const v = b.toString('ascii', start, start + len).replace(/\0.*$/u, '').trim()
  if (!/^[0-7]+$/u.test(v)) throw new Error('Invalid archive header')
  return Number.parseInt(v, 8)
}
function readTar(b: Buffer): Package[] {
  const pathField = (h: Buffer) => {
    const name = h.toString('utf8', 0, 100).replace(/\0.*$/u, '')
    const prefix = h.toString('ascii', 257, 262).startsWith('ustar') ? h.toString('utf8', 345, 500).replace(/\0.*$/u, '') : ''
    return prefix ? prefix + '/' + name : name
  }
  const rows: Package[] = []
  let p = 0
  let pending: string | undefined
  while (p + 512 <= b.length) {
    const h = b.subarray(p, p + 512)
    if (h.every(x => x === 0)) break
    const size = oct(h, 124, 12)
    const type = h[156]
    if (p + 512 + size > b.length) throw new Error('Truncated archive')
    const body = b.subarray(p + 512, p + 512 + size)
    p += 512 + Math.ceil(size / 512) * 512
    if (type === 0x78) {
      const t = body.toString('utf8')
      if (h.toString('ascii', 0, 100).startsWith('PaxHeaders')) {
        const m = /(?:^|\n)\d+ path=([^\n]+)/u.exec(t)
        if (!m) throw new Error('Invalid extended archive path')
        pending = m[1]
        continue
      }
    }
    if (type === 103) continue
    if (type === 76 || type === 0x4c) { pending = body.toString('utf8').replace(/\0+$/u, ''); continue }
    if (type === 53 || type === 0x35) continue
    if (type !== 0 && type !== 48 && type !== 55) throw new Error('Archive contains links or special files')
    if (body.length > PACKAGE_LIMITS.file) throw new Error('技能包里有单个文件超过 4 MiB 上限')
    rows.push({ path: pending ?? pathField(h), data: Buffer.from(body) })
    pending = undefined
    if (rows.length > PACKAGE_LIMITS.files + 1) throw new Error(`技能包最多 ${PACKAGE_LIMITS.files} 个文件`)
  }
  if (rows.length > PACKAGE_LIMITS.files) throw new Error(`技能包最多 ${PACKAGE_LIMITS.files} 个文件`)
  return rows
}
function readZip(b: Buffer): Package[] {
  let end = -1
  for (let i = Math.max(0, b.length - 22 - 0xffff); i + 22 <= b.length; i++) if (b.readUInt32LE(i) === 0x06054b50) end = i
  if (end < 0) throw new Error('Invalid ZIP index')
  const count = b.readUInt16LE(end + 10)
  let pos = b.readUInt32LE(end + 16)
  if (count === 65535 || pos === 0xffffffff) throw new Error('ZIP64 unsupported')
  if (count > PACKAGE_LIMITS.files) throw new Error(`技能包最多 ${PACKAGE_LIMITS.files} 个文件（当前 ${count} 个）`)
  const rows: Package[] = []
  let total = 0
  for (let z = 0; z < count; z++) {
    if (pos + 46 > b.length || b.readUInt32LE(pos) !== 0x02014b50) throw new Error('Invalid zip directory')
    const flags = b.readUInt16LE(pos + 8)
    const method = b.readUInt16LE(pos + 10)
    const comp = b.readUInt32LE(pos + 20)
    const size = b.readUInt32LE(pos + 24)
    const n = b.readUInt16LE(pos + 28)
    const extra = b.readUInt16LE(pos + 30)
    const comment = b.readUInt16LE(pos + 32)
    const mode = b.readUInt32LE(pos + 38) >>> 16
    const off = b.readUInt32LE(pos + 42)
    const name = b.toString('utf8', pos + 46, pos + 46 + n)
    pos += 46 + n + extra + comment
    if (name.endsWith('/')) continue
    if (flags & 1) throw new Error('Encrypted zip unsupported')
    if ((mode & 0o170000) === 0o120000) throw new Error('ZIP links are unsupported')
    if (comp === 0xffffffff || size === 0xffffffff || comp > MAX_BUNDLE_BYTES) throw new Error('ZIP size unsupported')
    if (size > PACKAGE_LIMITS.file) throw new Error('技能包里有单个文件超过 4 MiB 上限：' + name.slice(0, 120))
    if (off + 30 > b.length || b.readUInt32LE(off) !== 0x04034b50) throw new Error('Invalid zip entry')
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28)
    const raw = b.subarray(start, start + comp)
    if (raw.length !== comp) throw new Error('Truncated ZIP')
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: PACKAGE_LIMITS.file }) : undefined
    if (!data || data.length !== size) throw new Error('Unsupported archive entry')
    total += data.length
    if (total > PACKAGE_LIMITS.bytes) throw new Error('技能包总大小超过 12 MiB 上限')
    rows.push({ path: name, data })
  }
  return rows
}

/** Read a .zip or .tar.gz skill archive. Checks path traversal, links, entry sizes and totals before anything touches disk. */
export function archiveFiles(b: Buffer): Package[] {
  if (b.length === 0 || b.length > MAX_BUNDLE_BYTES) throw new Error('Archive is empty or larger than 16 MiB')
  let files: Package[]
  try {
    files = b[0] === 0x1f && b[1] === 0x8b
      ? readTar(gunzipSync(b, { maxOutputLength: MAX_BUNDLE_BYTES }))
      : b.length >= 4 && b.readUInt32LE(0) === 0x04034b50 ? readZip(b) : []
  } catch (err) {
    throw new Error('Invalid archive: ' + (err instanceof Error ? err.message : String(err)))
  }
  if (files.length === 0) throw new Error('Invalid archive: not a .zip or .tar.gz skill package')
  const normalized = readPackage(files)
  let result = normalized
  if (!normalized.some(f => f.path === 'SKILL.md')) {
    const tops = new Set(normalized.map(f => f.path.split('/')[0]!))
    const top = [...tops][0]
    if (tops.size === 1 && top && normalized.every(f => f.path.startsWith(top + '/')) && normalized.some(f => f.path === top + '/SKILL.md')) {
      result = normalized.map(f => ({ ...f, path: f.path.slice(top.length + 1) }))
    }
  }
  if (!result.some(f => f.path === 'SKILL.md')) throw new Error('Archive has no top-level SKILL.md')
  return result
}

/** Validate a SKILL.md about to be written or installed: ≤64 KiB, readable YAML, valid name and description. */
export function validateContent(content: Buffer | string, name?: string): { name: string; text: string } {
  const data = Buffer.from(content)
  if (data.length > MAX_SKILL_BYTES) {
    throw new Error(`SKILL.md 超过 64 KiB 上限（当前 ${data.length} 字节）：请精简说明，或把大段参考材料拆成单独文件` + (name ? `（${name}）` : ''))
  }
  const p = parseSkill(data.toString('utf8'))
  if ('problem' in p) throw new Error(p.problem)
  if (name !== undefined && p.skill.name !== name) throw new Error('Skill file name does not match YAML name')
  return { name: p.skill.name, text: data.toString('utf8') }
}

/** Validate an entire skill package: bounded files, valid SKILL.md ≤64 KiB (and its declared name), resources ≤4 MiB each. */
export function checkSkillBundle(files: Package[], name?: string, expectedDigest?: string): Package[] {
  const list = readPackage(files)
  if (list.length === 0) throw new Error('技能包是空的')
  const main = list.find(f => f.path === 'SKILL.md')
  if (!main) throw new Error('No top-level SKILL.md')
  if (expectedDigest !== undefined && hash(main.data) !== expectedDigest) throw new Error('Reviewed file digest differs')
  const checked = validateContent(main.data, name)
  if (name !== undefined && checked.name !== name) throw new Error('Skill file name does not match YAML name')
  for (const f of list) {
    if (f.path === 'SKILL.md') continue
    if (f.data.length > MAX_RESOURCE_BYTES) throw new Error('Resource file exceeds 4 MiB: ' + f.path.slice(0, 120))
  }
  return list
}

/** Text files under this size and without NUL bytes may be shown inline in a preview. */
export function previewText(path: string, data: Buffer, max = 256 * 1024): string | undefined {
  if (path === 'SKILL.md' || data.length > max) return undefined
  const probe = data.subarray(0, Math.min(data.length, 8192))
  if (probe.includes(0)) return undefined
  return data.toString('utf8')
}

export const withRepairedFrontmatter = (raw: string): string => repairSkillFrontmatter(raw)
export { repairSkillFrontmatter, setFrontmatterKey, withInvocation, withPreservedSwitchBytes, parseSkill, hash }

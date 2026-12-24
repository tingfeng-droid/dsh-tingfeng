import { existsSync, lstatSync, readFileSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { gunzipSync, inflateRawSync } from 'node:zlib'
import { parseSkill, setFrontmatterKey, repairSkillFrontmatter, withInvocation } from './frontmatter.ts'
export type Gateway = (url: string, signal?: AbortSignal) => Promise<{ ok: boolean; status: number; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer>; headers?: { get(key: string): string | null } }>
export interface Package { path: string; data: Buffer }
export interface MarketItem { id: string; name: string; description: string; repository: string; path: string; ref: string; source: string; tags: string[] }
export interface SkillRow { key: string; name: string; description: string; root: string; rootPath: string; path: string; layout: 'bundle' | 'flat'; hash: string; content: string; bytes: number; modifiedAt: string; invocation: { modelInvocable: boolean; userInvocable: boolean }; resources: number; blocked?: string; shadowedBy?: string; workspace?: string }
export const ROOTS = ['project-dsh', 'project-agents', 'user-dsh', 'user-agents'] as const
export type Root = typeof ROOTS[number]
const SKIP = new Set(['node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv'])
const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
const bad = (s: string) => s.includes('\0') || /^[a-z]:/iu.test(s) || s.startsWith('/') || s.split('/').some(p => p === '..' || p === '.' || !p)
export function safeArchivePath(raw: string): string | undefined { const s = raw.replaceAll('\\', '/').replace(/^(?:\.\/)+/u, ''); if (!s || bad(s)) return undefined; return s }
export function readPackage(files: Package[], limits: { count?: number; total?: number } = {}): Package[] {
  const fileLimit = limits.count ?? 300
  if (files.length > fileLimit) throw new Error('Skill package exceeds 300 files'); let total = 0; const seen = new Set<string>(); const result: Package[] = []
  for (const f of files) { if (!f || typeof f.path !== 'string' || !Buffer.isBuffer(f.data)) throw new Error('Invalid archive file'); const p = safeArchivePath(f.path); if (!p) throw new Error('Unsafe archive path'); const k = p.normalize('NFC').toLowerCase(); if (seen.has(k)) throw new Error('Duplicate archive file'); seen.add(k); if (p.startsWith('__MACOSX/') || p.endsWith('/.DS_Store')) continue; if (p.split('/').some(x => SKIP.has(x))) throw new Error('Archive contains dependency or version-control files'); total += f.data.length; const max = limits.total ?? 12 * 1024 * 1024; if (total > max) throw new Error('Package exceeds 12 MiB'); result.push({ path: p, data: Buffer.from(f.data) }) }
  return result
}
function oct(b: Buffer, start: number, len: number) { const v = b.toString('ascii', start, start + len).replace(/\0.*$/u, '').trim(); if (!/^[0-7]+$/u.test(v)) throw new Error('Invalid archive header'); return Number.parseInt(v, 8) }
function readTar(b: Buffer): Package[] { const pathField = (h: Buffer) => { const name = h.toString('utf8', 0, 100).replace(/\0.*$/u, ''); const prefix = h.toString('ascii', 257, 262).startsWith('ustar') ? h.toString('utf8', 345, 500).replace(/\0.*$/u, '') : ''; return prefix ? prefix + '/' + name : name }; const rows: Package[] = []; let p = 0, pending: string | undefined
  while (p + 512 <= b.length) { const h = b.subarray(p, p + 512); if (h.every(x => x === 0)) break; const size = oct(h, 124, 12), type = h[156]; if (p + 512 + size > b.length) throw new Error('Truncated archive'); const body = b.subarray(p + 512, p + 512 + size); p += 512 + Math.ceil(size / 512) * 512
    if (type === 0x78) { const t = body.toString('utf8'); if (h.toString('ascii', 0, 100).startsWith('PaxHeaders')) { const m = /(?:^|\n)\d+ path=([^\n]+)/u.exec(t); if (!m) throw new Error('Invalid extended archive path'); pending = m[1]; continue } }
    if (type === 103) continue; if (type === 76) { pending = body.toString('utf8').replace(/\0+$/u, ''); continue } if (type === 53) continue; if (type !== 0 && type !== 48 && type !== 55) throw new Error('Archive contains links or special files'); rows.push({ path: pending ?? pathField(h), data: Buffer.from(body) }); pending = undefined; if (rows.length > 301) throw new Error('Archive has too many files') }
  return rows
}
function readZip(b: Buffer): Package[] { let end = -1; for (let i = Math.max(0, b.length - 65557); i + 22 <= b.length; i++) if (b.readUInt32LE(i) === 0x06054b50) end = i; if (end < 0) throw new Error('Invalid ZIP index'); const count = b.readUInt16LE(end + 10); let pos = b.readUInt32LE(end + 16); if (count === 65535 || pos === 0xffffffff) throw new Error('ZIP64 unsupported'); const rows: Package[] = []
  for (let z = 0; z < count; z++) { if (pos + 46 > b.length || b.readUInt32LE(pos) !== 0x02014b50) throw new Error('Invalid zip directory'); const flags = b.readUInt16LE(pos + 8), method = b.readUInt16LE(pos + 10), comp = b.readUInt32LE(pos + 20), size = b.readUInt32LE(pos + 24), n = b.readUInt16LE(pos + 28), extra = b.readUInt16LE(pos + 30), comment = b.readUInt16LE(pos + 32), mode = b.readUInt32LE(pos + 38) >>> 16, off = b.readUInt32LE(pos + 42); const name = b.toString('utf8', pos + 46, pos + 46 + n); pos += 46 + n + extra + comment; if (name.endsWith('/')) continue; if (flags & 1) throw new Error('Encrypted zip unsupported'); if ((mode & 0o170000) === 0o120000) throw new Error('ZIP links are unsupported'); if (comp === 0xffffffff || size === 0xffffffff || comp > 16 * 1024 * 1024) throw new Error('ZIP size unsupported'); if (off + 30 > b.length || b.readUInt32LE(off) !== 0x04034b50) throw new Error('Invalid zip entry'); const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28); const raw = b.subarray(start, start + comp); if (raw.length !== comp) throw new Error('Truncated ZIP'); const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: 12 * 1024 * 1024 }) : undefined; if (!data || data.length !== size) throw new Error('Unsupported archive entry'); rows.push({ path: name, data }) }
  return rows
}
export function archiveFiles(b: Buffer): Package[] {
  if (b.length === 0 || b.length > 16 * 1024 * 1024) throw new Error('Archive is empty or larger than 16 MiB'); let files: Package[]
  try { files = b[0] === 0x1f && b[1] === 0x8b ? readTar(gunzipSync(b, { maxOutputLength: 16 * 1024 * 1024 })) : b.readUInt32LE(0) === 0x04034b50 ? readZip(b) : [] } catch (err) { throw new Error('Invalid archive: ' + (err instanceof Error ? err.message : String(err))) }
  const normalized = readPackage(files); let result = normalized; if (!normalized.some(f => f.path === 'SKILL.md')) { const tops = new Set(normalized.map(f => f.path.split('/')[0]!)); const top = [...tops][0]; if (tops.size === 1 && top && normalized.every(f => f.path.startsWith(top + '/')) && normalized.some(f => f.path === top + '/SKILL.md')) result = normalized.map(f => ({ ...f, path: f.path.slice(top.length + 1) })) }
  if (!result.some(f => f.path === 'SKILL.md')) throw new Error('Archive has no top-level SKILL.md'); return result
}
export function validateContent(content: Buffer | string, name?: string): { name: string; text: string } { const data = Buffer.from(content); if (data.length > 64 * 1024) throw new Error('SKILL.md exceeds 64 KiB'); const p = parseSkill(data.toString('utf8')); if ('problem' in p) throw new Error(p.problem); if (name !== undefined && p.skill.name !== name) throw new Error('Skill file name does not match YAML name'); return { name: p.skill.name, text: data.toString('utf8') } }
export function checkSkillBundle(files: Package[], name: string, expectedDigest?: string): Package[] { const list = readPackage(files); const main = list.find(f => f.path === 'SKILL.md'); if (!main) throw new Error('No top-level SKILL.md'); if (expectedDigest && hash(main.data) !== expectedDigest) throw new Error('Reviewed file digest differs'); validateContent(main.data, name); for (const f of list) { if (f.path === 'SKILL.md') continue; if (f.data.length > 4 * 1024 * 1024) throw new Error('Resource file exceeds 4 MiB'); if (f.path.split('/').some(p => p.startsWith('.dsh-tingfeng-skill-state'))) throw new Error('Invalid package path') }; return list }
export const withRepairedFrontmatter = (raw: string) => repairSkillFrontmatter(raw)
export const withCompatibleSwitches = (raw: string, model: boolean, user: boolean) => withPreservedSwitchBytes(raw, { modelInvocable: model, userInvocable: user })
export { setFrontmatterKey, withInvocation, repairSkillFrontmatter, parseSkill }

import { withPreservedSwitchBytes } from './frontmatter.ts'

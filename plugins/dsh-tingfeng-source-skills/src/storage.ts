import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

export interface SkillFile { path: string; data: Buffer }
export interface Version { id: string; key: string; reason: string; at: string; hash: string; content: string; only?: string[]; files?: SkillFile[] }
export interface TrashRecord { id: string; key: string; root: string; path: string; name: string; at: string }
export const SHA = (v: Buffer | string) => createHash('sha256').update(v).digest('hex')
const isAbsent = (e: unknown) => !e || (e as NodeJS.ErrnoException).code !== 'ENOENT' && (e as NodeJS.ErrnoException).code !== 'ENOTDIR'

/** State is owned by the library, never mixed into the skill folders. */
export class SkillsStore {
  constructor(private readonly root: string) {}
  state(...parts: string[]): string { return join(this.root, ...parts) }
  json<T>(path: string, fallback: T): T { try { if (!existsSync(path)) return fallback; return JSON.parse(readFileSync(path, 'utf8')) as T } catch { return fallback } }
  write(path: string, bytes: Buffer | string): void {
    mkdirSync(dirname(path), { recursive: true }); const tmp = path + '.' + Math.random().toString(36).slice(2) + '.tmp'; try { writeFileSync(tmp, bytes, { flag: 'wx' }); renameSync(tmp, path) } finally { rmSync(tmp, { force: true }) }
  }
  private versionRoot(key: string): string { return this.state('versions', SHA(key).slice(0, 24)) }
  versions(key: string): Version[] { return this.json<Version[]>(join(this.versionRoot(key), 'index.json'), []) }
  async record(key: string, version: Version): Promise<Version> {
    const dir = this.versionRoot(key), next = [...this.versions(key).filter(v => v.id !== version.id), version].slice(-40)
    this.write(join(dir, version.id, 'SKILL.md'), version.content)
    for (const f of version.files ?? []) this.write(join(dir, version.id, f.path), f.data)
    this.write(join(dir, 'index.json'), JSON.stringify(next)); return version
  }
  identity(hash: string): string { return hash }
  filePaths(dir: string, prefix = ''): string[] {
    const list: string[] = []
    try {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const name = prefix ? prefix + '/' + e.name : e.name
        if (e.isSymbolicLink()) continue
        if (e.isDirectory()) list.push(...this.filePaths(join(dir, e.name), name)); else if (e.isFile() && name !== 'SKILL.md') list.push(name)
      }
    } catch (e) { if (isAbsent(e)) return []; throw e }
    return list
  }
  private nextId(prefix: string): string { return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) }
  archive(input: { source: string; rootPath: string; key: string; layout: string; workspace?: string; name?: string }): TrashRecord {
    const id = this.nextId('trash'), base = this.state('trash', id), dest = join(base, 'skill'); mkdirSync(dirname(dest), { recursive: true })
    renameSync(input.source, dest)
    const record: TrashRecord = { id, key: input.key, root: input.rootPath, path: dest, name: input.name ?? input.key, at: new Date().toISOString() }
    this.write(join(base, 'manifest.json'), JSON.stringify({ ...record, layout: input.layout, ...(input.workspace ? { workspace: input.workspace } : {}) })); return record
  }
  list(): Array<TrashRecord & { layout?: string; workspace?: string; files: string[]; bytes: number }> {
    const base = this.state('trash'); if (!existsSync(base)) return []
    return readdirSync(base).flatMap(id => { const record = this.json<any>(join(base, id, 'manifest.json'), undefined); if (!record || !existsSync(record.path)) return []; const files = lstatSync(record.path).isDirectory() ? this.filePaths(record.path) : []; const names = lstatSync(record.path).isDirectory() ? ['SKILL.md', ...files] : []; return [{ ...record, id, files, bytes: names.reduce((n, f) => n + statSync(join(record.path, f)).size, 0) }] })
  }
  restore(record: TrashRecord, to: string): void { if (existsSync(to)) throw new Error('Restore target already exists'); mkdirSync(dirname(to), { recursive: true }); renameSync(record.path, to); rmSync(dirname(record.path), { recursive: true, force: true }) }
  purge(record: TrashRecord): void { const base = this.state('trash'); if (!record.id.startsWith('trash-') || dirname(record.path) !== join(base, record.id) || relative(base, record.path).startsWith('..')) throw new Error('Invalid trash location'); rmSync(dirname(record.path), { recursive: true, force: true }) }
  staging(id: string): string { return this.state('staged', id) }
  async stage(skill: string, files: SkillFile[]): Promise<string> { const id = this.nextId('stage'); const dir = join(this.staging(id), 'skill'); mkdirSync(dir, { recursive: true }); for (const f of files) { if (f.path === '..' || f.path.includes('\\') || f.path.startsWith('/') || /(?:^|\/)(?:\.git|node_modules|\.dsh-tingfeng-skill-state)(?:\/|$)/u.test(f.path)) throw new Error('Invalid package path'); this.write(join(dir, f.path), f.data) } this.write(join(this.staging(id), 'manifest.json'), JSON.stringify({ name: skill, files })); return id }
  staged(id: string): { name: string; files: SkillFile[] } { if (!/^stage-[a-z0-9]+-[a-z0-9]+$/u.test(id)) throw new Error('Invalid staged ID'); const m = this.json<any>(join(this.staging(id), 'manifest.json'), undefined); if (!m) throw new Error('Staged skill was not found'); return m }
  async install(id: string, root: string, name: string): Promise<void> { const manifest = this.staged(id); if (manifest.name !== name) throw new Error('Package name changed'); const dest = join(root, name); if (existsSync(dest)) throw new Error('Destination exists'); mkdirSync(root, { recursive: true }); renameSync(join(this.staging(id), 'skill'), dest) }
}

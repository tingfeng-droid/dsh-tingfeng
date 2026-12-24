import { withPreservedSwitchBytes } from './frontmatter.ts'
import { repairSkillFrontmatter } from './frontmatter.ts'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { archiveFiles, checkSkillBundle, parseSkill, setFrontmatterKey, withCompatibleSwitches, validateContent, safeArchivePath, type Gateway, type MarketItem, type Package, ROOTS, type Root, type SkillRow } from './data.ts'
export type { Gateway, MarketItem, Package, Root }
export interface Target { root: Root; key: string; workspace?: string; allowLinks?: boolean }
export interface LoadedSkill extends SkillRow { rootWritable: boolean; linked: boolean; files: Array<{path: string; bytes: number; hash: string}>; versions: any[] }
const MAX_BYTES = 16 * 1024 * 1024, MAX_FILE = 4 * 1024 * 1024
const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
const now = () => new Date().toISOString()
const read = (value: unknown, name: string): string => { if (typeof value !== 'string' || !value.trim() || /[\0\r\n]/u.test(value)) throw new Error(name + ' must be a non-empty line of text'); return value.trim() }
const skillName = (value: string): string => { if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value) || value.length > 64) throw new Error('Skill names use lowercase letters, digits and hyphens'); return value }
const has = (p: string): boolean => { try { lstatSync(p); return true } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') return false; throw e } }
const wail = (v: string): string => { if (!safeArchivePath(v)) throw new Error('Unsafe relative path: ' + v.slice(0, 128)); return v }
const obj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
const ignore = new Set(['node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv'])

/** Persistent library storage; model-facing APIs never hold this instance. */
export class SkillsService {
  readonly homeDsh: string; readonly homeAgents: string; readonly dataDir: string
  private queued: Promise<unknown> = Promise.resolve()
  constructor(dataDir: string, private homes: { dshHome?: string; agentsHome?: string } = {}, private gateway?: Gateway) {
    this.homeDsh = resolve(homes.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'))
    this.homeAgents = resolve(homes.agentsHome ?? process.env.DSH_AGENTS_HOME ?? join(homedir(), '.agents'))
    this.dataDir = resolve(dataDir || join(this.homeDsh, 'dsh-tingfeng-skills'))
  }
  roots(workspace?: string): Array<{ kind: Root; path: string; workspace?: string }> {
    let project = workspace?.trim() ? resolve(workspace) : undefined
    if (project) while (!has(join(project, '.git'))) { const parent = dirname(project); if (parent === project) { project = resolve(workspace!); break } project = parent }
    return [...(project ? [{ kind: 'project-dsh' as const, path: join(project, '.dsh', 'skills'), workspace: project }, { kind: 'project-agents' as const, path: join(project, '.agents', 'skills'), workspace: project }] : []), { kind: 'user-dsh', path: join(this.homeDsh, 'skills') }, { kind: 'user-agents', path: join(this.homeAgents, 'skills') }]
  }
  private target(raw: unknown): Target {
    if (!obj(raw)) throw new Error('Missing skill target')
    const root = ROOTS.find(r => r === raw.root); if (!root) throw new Error('Choose a valid skill root')
    if (raw.workspace !== undefined && typeof raw.workspace !== 'string') throw new Error('Workspace must be text')
    const ws = raw.workspace?.trim(); if (root.startsWith('project-') && !ws) throw new Error('Choose a workspace for a project skill')
    return { root, key: skillName(read(raw.key, 'key')), allowLinks: raw.allowLinks === true, ...(ws ? { workspace: resolve(ws) } : {}) }
  }
  private locate(raw: unknown) {
    const t = this.target(raw), ws = t.workspace, root = this.roots(ws).find(r => r.kind === t.root!)
    if (!root) throw new Error('Skill root is unavailable')
    const bundle = join(root.path, t.key), flat = join(root.path, t.key + '.md')
    const bundleExists = has(bundle), fileExists = has(flat); if (!bundleExists && !fileExists) throw new Error('Skill not found')
    if (bundleExists && fileExists) throw new Error('Both a bundle and Markdown file use the same name; choose another name to resolve the ambiguity')
    return { t, root, file: bundleExists ? join(bundle, 'SKILL.md') : flat, layout: bundleExists ? 'bundle' as const : 'flat' as const }
  }
  private pathFiles(rootDir: string, prefix = '', visited = new Set<string>()): string[] {
    if (!has(rootDir)) return []
    const actual = realpathSync(rootDir); if (visited.has(actual)) throw new Error('Resource directories form a cycle'); visited.add(actual)
    const result: string[] = []
    for (const e of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(rootDir, e.name), r = prefix ? prefix + '/' + e.name : e.name
      if (r === 'SKILL.md') continue
      if (e.isSymbolicLink()) throw new Error('Linked resource is protected: ' + r)
      if (ignore.has(e.name) || e.name === '.dsh-tingfeng-skill-state') continue
      if (e.isDirectory()) result.push(...this.pathFiles(p, r, new Set(visited)))
      else if (e.isFile()) result.push(r)
      if (result.length > 1023) throw new Error('Skill exceeds 1024 files')
    }
    return result
  }
  catalog(workspace?: string) {
    const roots = this.roots(workspace).map((r: any) => ({ ...r, exists: existsSync(r.path), skills: [] as SkillRow[] })); const skills: SkillRow[] = []; const problems: Array<{ root: string; key: string; path: string; reason: string }> = []
    for (const root of roots) {
      if (!root.exists) continue
      for (const e of readdirSync(root.path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.isSymbolicLink() || (e.name === '.system' && root.kind === 'user-dsh')) continue
        const abs = join(root.path, e.name), isDir = e.isDirectory(); if (!isDir && !e.name.endsWith('.md')) continue
        const key = isDir ? e.name : e.name.slice(0, -3), file = isDir ? join(abs, 'SKILL.md') : abs
        try {
          skillName(key); if (root.skills.some((s: any) => s.key === key)) throw new Error('Duplicate skill name in this root')
          const raw = readFileSync(file), checked = validateContent(raw, key), parsed = parseSkill(raw.toString('utf8')); if ('problem' in parsed) throw new Error(parsed.problem)
          const resources = isDir ? this.pathFiles(abs) : [], blocked = isDir ? false : lstatSync(abs).isSymbolicLink()
          const st = statSync(file), bytes = raw.length + resources.reduce((n: number, p: string) => n + statSync(join(abs, p)).size, 0)
          if (bytes > MAX_BYTES || resources.some((p: any) => statSync(join(abs, p)).size > MAX_FILE)) throw new Error('Skill exceeds the 16 MiB / 4 MiB resource limits')
          const row: SkillRow = { key, name: checked.name, description: parsed.skill.description, root: root.kind, rootPath: root.path, path: file, layout: isDir ? 'bundle' : 'flat', hash: hash(raw), content: raw.toString('utf8'), bytes: raw.length, modifiedAt: st.mtime.toISOString(), invocation: parsed.skill.invocation, resources: resources.length, ...(blocked ? { blocked: 'Linked skill is read-only unless explicit target editing is allowed' } : {}), ...(root.workspace ? { workspace: root.workspace } : {}) }
          root.skills.push(row); skills.push(row)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') continue
          problems.push({ root: root.kind, key, path: file, reason: error instanceof Error ? error.message : String(error) })
        }
      }
    }
    const rank: Record<Root, number> = { 'project-dsh': 0, 'project-agents': 1, 'user-dsh': 2, 'user-agents': 3 }
    for (const row of skills) { const winner = skills.find(x => x.name === row.name && rank[x.root as Root] < rank[row.root as Root]); if (winner) row.shadowedBy = winner.root + ':' + winner.key }
    return { roots, skills, problems }
  }
  private row(t: Target): SkillRow { const row = this.catalog(t.workspace).skills.find(x => x.root === t.root && x.key === t.key); if (!row) throw new Error('Skill not found'); return row }
  private guard(row: SkillRow, expected: string, allowed: boolean): void { if (expected !== row.hash) throw new Error('Skill changed; reload before saving'); if (row.blocked && !allowed) throw new Error(row.blocked) }
  private files(row: SkillRow) {
    const dir = row.layout === 'bundle' ? dirname(row.path) : row.rootPath; const primary = readFileSync(row.path); const others = row.layout === 'bundle' ? this.pathFiles(dir).map((p: any) => ({ path: p, data: readFileSync(join(dir, p)) })) : []
    return { dir, primary, others, all: [{ path: 'SKILL.md', data: primary }, ...others] }
  }
  private versionRoot(t: Target): string { return join(this.dataDir, 'backups', hash(t.root + ':' + t.key).slice(0, 24)) }
  private versions(t: Target): any[] { const p = join(this.versionRoot(t), 'index.json'); try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : [] } catch { return [] } }
  private record(t: Target, reason: string, result: ReturnType<SkillsLibrary['files']>): void {
    const dir = join(this.versionRoot(t), randomUUID()); mkdirSync(join(dir, 'files'), { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), result.primary)
    for (const f of result.others) { const p = join(dir, 'files', f.path); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data) }
    const v = { id: basename(dir), at: now(), reason, hash: hash(result.primary), content: result.primary.toString('utf8'), files: result.others.map((f: any) => f.path) }
    const versions = this.versions(t); const index = join(this.versionRoot(t), 'index.json'); mkdirSync(dirname(index), { recursive: true }); const temporary=index+'.'+randomUUID()+'.tmp'; writeFileSync(temporary,JSON.stringify([v,...versions].slice(0,40))); renameSync(temporary,index); 
    for (const old of versions.slice(39)) rmSync(join(this.versionRoot(t), old.id), { recursive: true, force: true })
  }
  async overview(workspace?: string) { const snapshot = this.catalog(workspace), trash = await this.trash(); return { ...snapshot, trash: trash.map((x: any) => ({ id: x.id, name: x.name, at: x.at, key: x.key, root: x.root, bytes: x.bytes })) } }
  async detail(raw: unknown, ws?: string) {
    const { t, file, layout } = this.locate({ ...(obj(raw) ? raw : {}), workspace: ws }); const row = this.catalog(ws).skills.find(x => x.root === t.root && x.key === t.key); if (!row) throw new Error('Skill not found'); const source = this.files(row)
    return { ...row, rootWritable: !lstatSync(row.rootPath).isSymbolicLink(), linked: Boolean(row.blocked), files: source.others.map((f: any) => ({ path: f.path, bytes: f.data.length, hash: hash(f.data) })), versions: this.versions(t).map((v: any) => ({ ...v, content: readFileSync(join(this.versionRoot(t), v.id, 'SKILL.md'), 'utf8') })), layout }
  }
  async save(raw: Record<string, any>) {
    const t = this.target(raw), call = this.now(); return this.serial(async () => {
      const row = this.row(t); this.guard(row, raw.expectedHash, t.allowLinks === true); const source = this.files(row)
      let text = raw.content === undefined ? row.content : repairSkillFrontmatter(raw.content); validateContent(text, row.name)
      const files = raw.files; if (files !== undefined && !obj(files)) throw new Error('Files must be a path-to-base64 map'); const patch: Array<[string, Buffer]> = []
      for (const [path, encoded] of Object.entries(files ?? {})) { const rel = wail(path); if (rel === 'SKILL.md' || rel.split('/').some((s: any) => ignore.has(s) || s === '.dsh-tingfeng-skill-state')) throw new Error('Invalid editable path'); if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded) || encoded.length > Math.ceil(MAX_FILE / 3) * 4 + 4) throw new Error('Resource must be bounded base64 text'); const data = Buffer.from(encoded, 'base64'); if (data.length > MAX_FILE || (encoded && !Buffer.from(encoded, 'base64').toString('base64').replace(/=+$/u, '').startsWith(encoded.replace(/=+$/u, '')))) throw new Error('Invalid base64 or file exceeds 4 MiB'); if (has(join(source.dir, rel)) && lstatSync(join(source.dir, rel)).isSymbolicLink() && !t.allowLinks) throw new Error('Linked resource is read-only'); patch.push([rel, data]) }
      if (patch.length && row.layout !== 'bundle') throw new Error('Flat skills do not support resources; add a bundle first'); if (text === row.content && patch.length === 0) return this.detail(t)
      const total = Buffer.byteLength(text) + source.others.reduce((n, f) => n + (patch.find(([p]) => p === f.path)?.[1].length ?? f.data.length), 0) + patch.filter(([p]) => !source.others.some(f => f.path === p)).reduce((n, [, d]) => n + d.length, 0); if (total > MAX_BYTES || source.others.length + patch.length > 1024) throw new Error('Skill would exceed the size or file limit')
      if (raw.confirm !== true) throw new Error('Confirm saving this skill'); this.sync(call); await Promise.resolve(); this.record(t, 'edit', source)
      for (const [rel, data] of patch) { const p = join(source.dir, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data) }
      if (text !== row.content) writeFileSync(row.path, text); return this.detail(t)
    })
  }
  async switchInvocation(raw: Record<string, any>) {
    const t = this.target(raw); return this.serial(async () => { const row = this.row(t); this.guard(row, raw.expectedHash, t.allowLinks === true); if (typeof raw.modelInvocable !== 'boolean' || typeof raw.userInvocable !== 'boolean') throw new Error('Model and user switches must be booleans'); const content = withPreservedSwitchBytes(row.content, { modelInvocable: raw.modelInvocable, userInvocable: raw.userInvocable }); if (raw.confirm !== true) throw new Error('Confirm changing invocation switches'); validateContent(content, row.name); this.record(t, 'invocation', this.files(row)); writeFileSync(row.path, content); return this.detail({ root: t.root, key: t.key }) })
  }
  async rollback(raw: Record<string, any>) {
    const t = this.target(raw); return this.serial(async () => { const row = this.row(t); this.guard(row, raw.expectedHash, t.allowLinks === true); const versions = this.versions(t), v = versions.find((x: any) => x.id === raw.versionId); if (!v) throw new Error('Version not found for this skill'); validateContent(v.content, row.name); const source = this.files(row); this.record(t, 'before rollback', source); for (const p of v.files ?? []) { const rel = wail(p); const data = readFileSync(join(this.versionRoot(t), v.id, 'files', rel)); if (has(join(source.dir, rel)) && lstatSync(join(source.dir, rel)).isSymbolicLink() && !t.allowLinks) throw new Error('Linked resource is read-only'); writeFileSync(join(source.dir, rel), data) } writeFileSync(row.path, v.content); return this.detail(t) })
  }
  async rename(raw: Record<string, any>) {
    const t = this.target(raw), name = skillName(read(raw.nextName, 'nextName')); const base = this.locate(t), row = this.row(t); this.guard(row, raw.expectedHash, t.allowLinks === true)
    if (name === row.key) throw new Error('New name equals current name'); if (base.layout !== 'bundle') throw new Error('Only bundle skills can be renamed'); const dest = join(base.root.path, name); if (has(dest) || has(dest + '.md') || this.catalog(t.workspace).skills.some(x => x.root === t.root && x.name === name)) throw new Error('Another skill uses that name')
    const after = setFrontmatterKey(row.content, 'name', name); validateContent(after, name); const changes = [{ path: row.path, oldName: row.key, newName: name, before: row.content, after }, { from: dirname(row.path), to: dest }]
    if (raw.confirm !== true) return { from: row.key, to: name, changes, expectedHash: row.hash }
    return this.serial(async () => { const row2 = this.row(t); this.guard(row2, raw.expectedHash, t.allowLinks === true); const from = dirname(row2.path), dest2 = join(base.root.path, name); if (has(dest2) || has(dest2 + '.md')) throw new Error('Destination now exists'); this.record(t, 'rename', this.files(row2)); renameSync(from, dest2); try { writeFileSync(join(dest2, 'SKILL.md'), after); const folder = this.versionRoot(t), targetFolder = this.versionRoot({ ...t, key: name }); if (existsSync(folder) && !existsSync(targetFolder)) renameSync(folder, targetFolder); return { ...await this.detail({ ...t, key: name }), changes } } catch (error) { if (!has(from) && has(dest2)) renameSync(dest2, from); throw error } })
  }
  private async trashDir(workspace?: string) { const path = join(this.dataDir, 'trash'); if (!has(path)) return []; const list: any[] = []; for (const id of readdirSync(path).sort()) { const dir = join(path, id); try { const m = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')); if (!has(join(dir, 'skill'))) continue; if (workspace !== undefined && m.workspace !== workspace) continue; list.push(m) } catch { continue } } return list }
  async trash() { return Promise.all((await this.trashDir()).map(async m => ({ ...m, bytes: statSync(join(this.dataDir, 'trash', m.id, 'skill')).isDirectory() ? readdirSync(join(this.dataDir, 'trash', m.id, 'skill'), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).reduce((n, e) => n + statSync(join(e.parentPath, e.name)).size, 0) : statSync(join(this.dataDir, 'trash', m.id, 'skill')).size }))) }
  async remove(raw: Record<string, any>) { const t = this.target(raw); return this.serial(async () => { const row = this.row(t); this.guard(row, raw.expectedHash, t.allowLinks === true); if (raw.confirm !== true) throw new Error('Confirm moving this skill into Trash'); this.record(t, 'before trash', this.files(row)); const id = 'trash-' + randomUUID(), dir = join(this.dataDir, 'trash', id); const data = this.files(row); mkdirSync(join(dir, 'skill'), { recursive: true }); for (const f of data.all) { const p = join(dir, 'skill', f.path); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data) } const meta = { id, name: row.name, key: row.key, root: row.rootPath, at: now(), originalPath: row.layout === 'bundle' ? dirname(row.path) : row.path, layout: row.layout, ...(row.workspace ? { workspace: row.workspace } : {}) }; writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta)); rmSync(meta.originalPath, { recursive: true, force: true }); return meta }) }
  async restorePreview(raw: Record<string, any>) { const row = (await this.trashDir(typeof raw.workspace === 'string' ? raw.workspace : undefined)).find((x: any) => x.id === raw.id); if (!row) throw new Error('Trash entry not found'); if (!this.roots().some(r => r.path === row.root)) throw new Error('Original skill root is unavailable'); if (raw.root !== undefined && this.roots(typeof raw.workspace === 'string' ? raw.workspace : undefined).find(r => r.kind === raw.root)?.path !== row.root) throw new Error('Moving between roots is not supported'); const key = skillName(typeof raw.name === 'string' ? raw.name : row.key); const target = join(row.root, key + (row.layout === 'flat' ? '.md' : '')); return { ...row, key, target, conflict: has(target), changes: [{ from: raw.id, to: target }, ...(key === row.key && row.layout === 'bundle' ? [] : [{ path: 'SKILL.md', oldName: row.key, newName: key }])] } }
  async restoreTrash(raw: Record<string, any>) { return this.serial(async () => { if (raw.confirm !== true) throw new Error('Confirm restoring to the reviewed location'); const plan = await this.restorePreview(raw); if (plan.conflict) throw new Error('Restore destination already exists'); const source = join(this.dataDir, 'trash', plan.id, 'skill'); if (plan.layout === 'bundle') { const current = readFileSync(join(source, 'SKILL.md'), 'utf8'); validateContent(current, plan.key); const next = setFrontmatterKey(current, 'name', plan.key); if (next !== current) writeFileSync(join(source, 'SKILL.md'), next) } mkdirSync(dirname(plan.target), { recursive: true }); if (plan.key !== plan.key) {} renameSync(source, plan.target); rmSync(join(this.dataDir, 'trash', plan.id), { recursive: true, force: true }); return { ...plan, path: plan.target, moved: true } }) }
  async purgeTrash(raw: Record<string, any>) { return this.serial(async () => { if (raw.confirm !== true) throw new Error('Confirm permanent deletion'); const item = (await this.trashDir()).find((x: any) => x.id === raw.id); if (!item) throw new Error('Trash entry not found'); const dir = join(this.dataDir, 'trash', item.id); const r = relative(this.dataDir, dir); if (r.startsWith('..') || r.includes(sep + '..' + sep)) throw new Error('Invalid trash reference'); rmSync(dir, { recursive: true, force: true }); return { purged: item.id } }) }
  async emptyTrash(raw: Record<string, any>) { return this.serial(async () => { if (raw.confirm !== true) throw new Error('Confirm clearing Trash'); const list = await this.trashDir(typeof raw.workspace === 'string' ? raw.workspace : undefined); for (const item of list) rmSync(join(this.dataDir, 'trash', item.id), { recursive: true, force: true }); return { purged: list.length } }) }
  async file(raw: unknown, path: string) { const row = await this.detail(raw); const rel = wail(path); if (rel === 'SKILL.md') return { path: 'SKILL.md', content: row.content }; if (!row.files.some((f: any) => f.path === rel)) throw new Error('Resource not found'); const found = join(dirname(row.path), rel); if (lstatSync(found).isSymbolicLink()) throw new Error('Linked resource is read-only'); if (statSync(found).size > MAX_FILE) throw new Error('File exceeds 4 MiB'); return { path: rel, content: readFileSync(found, 'utf8') } }
  async market(query?: string) { const { officialCatalog } = await import('./official.ts'); const items = officialCatalog(); return { items: query ? items.filter((s: any) => `${s.name} ${s.description} ${s.repository} ${s.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())) : items } }
  async preview(raw: Record<string, any>, signal?: AbortSignal) {
    if (typeof raw.archive === 'string') { const list = archiveFiles(Buffer.from(raw.archive, 'base64')); const main = list.find((f: Package) => f.path === 'SKILL.md')!; if (!main) throw new Error('Archive needs SKILL.md'); const parsed = parseSkill(main.data.toString('utf8')); if ('problem' in parsed) throw new Error(parsed.problem); const name = skillName(parsed.skill.name); return { name, description: parsed.skill.description, repository: '', source: 'archive', files: list.map((f: Package) => ({ path: f.path, bytes: f.data.length, sha256: hash(f.data) })), content: main.data.toString('utf8'), packages: list } }
    const { officialCatalog } = await import('./official.ts'); const item = officialCatalog().find((s: any) => s.id === raw.id), repo = raw.repo || item?.repository; if (typeof repo !== 'string' || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/u.test(repo)) throw new Error('Enter a public GitHub repository or pick a featured skill')
    if (typeof this.gateway !== 'function') throw new Error('No gateway'); const ref = item?.ref || raw.ref || 'main'; if (!/^[A-Za-z0-9_./-]{1,120}$/u.test(ref) || ref.split('/').some((p: any) => p === '..' || p === '.' || p === '')) throw new Error('Invalid branch or tag'); const match = /github\.com\/([^/]+)\/([^/]+)/u.exec(repo)!; const apiUrl = `https://api.github.com/repos/${match[1]}/${match[2]}/git/trees/${encodeURIComponent(ref)}?recursive=1`; const connect = async (url: string) => { const r = await (this.gateway as any)(url, signal); if (!r.ok || r.status !== 200) throw new Error('Package source returned HTTP ' + r.status); const data = Buffer.from(await r.arrayBuffer()); if (data.length > 16 * 1024 * 1024) throw new Error('Package fetch exceeds 16 MiB'); return data }
    const tree = JSON.parse((await connect(apiUrl)).toString('utf8')); if (!Array.isArray(tree?.tree) || tree.truncated) throw new Error('Repository tree needs to be complete'); const blobs = tree.tree.filter((e: any) => e?.type === 'blob' && typeof e.path === 'string') as Array<{path: string}>; const paths = blobs.filter(e => e.path.endsWith('/SKILL.md')).map((e: any) => e.path.slice(0, -'/SKILL.md'.length)); const dir = item?.path ?? (typeof raw.path === 'string' && raw.path ? wail(raw.path) : '')
    let chosen = dir; if (!chosen) { if (paths.includes('')) chosen = ''; else if (paths.length === 1) chosen = paths[0]!; else if (paths.length === 0) throw new Error('No SKILL.md found in this repository'); else throw new Error('Choose one skill directory from this repository') }
    if (chosen && !paths.includes(chosen)) throw new Error('This directory does not contain a SKILL.md'); const prefix = chosen ? chosen + '/' : ''; const entries = blobs.filter(e => e.path.startsWith(prefix)); if (entries.length === 0 || entries.length > 300) throw new Error('Package must contain 1–300 files'); const files: Package[] = []; let total = 0
    for (const entry of entries) { const rel = wail(entry.path.slice(prefix.length)); if (ignore.has(rel.split('/')[0]!)) throw new Error('Package includes dependency or VCS files'); const bytes = await connect(`https://raw.githubusercontent.com/${match[1]}/${match[2]}/${ref.split('/').map(encodeURIComponent).join('/')}/${entry.path.split('/').map(encodeURIComponent).join('/')}`); total += bytes.length; if (total > 12 * 1024 * 1024 || bytes.length > 4 * 1024 * 1024) throw new Error('Package exceeds file limits'); files.push({ path: rel, data: bytes }) }
    const main = files.find(f => f.path === 'SKILL.md'); if (!main) throw new Error('Package is missing SKILL.md'); const parsed = parseSkill(main.data.toString('utf8')); if ('problem' in parsed) throw new Error(parsed.problem); const name = skillName(parsed.skill.name); checkSkillBundle(files, name); const existing = this.catalog().skills.find((s: any) => s.name === name && s.root === 'user-dsh'); return { name, repository: repo.replace(/\/+$/u, ''), source: repo.slice(0, -1) + '/' + chosen, ref, path: chosen, description: item?.description || parsed.skill.description, files: files.map((f: any) => ({ path: f.path, bytes: f.data.length, sha256: hash(f.data) })), content: main.data.toString('utf8'), packages: files, existing: existing ? { root: existing.root, key: existing.key, hash: existing.hash } : null }
  }
  async stagePackage(raw: Record<string, any>, signal?: AbortSignal) { if (raw.confirm !== true) throw new Error('Review and confirm downloaded files before staging'); return this.serial(async () => { const p = await this.preview(raw, signal); if (typeof raw.name === 'string' && raw.name && raw.name !== p.name) throw new Error('Name must match SKILL.md'); const files = p.packages as Package[]; checkSkillBundle(files, p.name); const id = 'stage-' + randomUUID(), dir = join(this.dataDir, 'staged', id); for (const f of files) { const dest = join(dir, 'skill', f.path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, f.data) } const manifest = { id, name: p.name, source: p.source, description: p.description, files: p.files, content: p.content, at: now() }; writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest)); return manifest }) }
  async staged() { const path = join(this.dataDir, 'staged'); if (!has(path)) return []; return readdirSync(path).flatMap(id => { try { return [JSON.parse(readFileSync(join(path, id, 'manifest.json'), 'utf8')) as Record<string, any>] } catch { return [] } }) }
  async stagedFile(raw: Record<string, any>, file = 'SKILL.md') { const item = (await this.staged()).find(x => x.id === raw.id); if (!item) throw new Error('Staged package not found'); const p = wail(file); if (!item.files.some((f: any) => f.path === p)) throw new Error('File was not staged'); return { path: p, content: readFileSync(join(this.dataDir, 'staged', item.id, 'skill', p), 'utf8') } }
  async installStaged(raw: Record<string, any>) { if (raw.confirm !== true) throw new Error('Confirm selected package and destination'); return this.serial(async () => { const item = (await this.staged()).find(x => x.id === raw.id); if (!item) throw new Error('Staged package not found'); const name = skillName(item.name); const t = this.target({ root: raw.root ?? 'user-dsh', key: name, ...(raw.workspace ? { workspace: raw.workspace } : {}), allowLinks: raw.allowLinks === true }), source = join(this.dataDir, 'staged', item.id, 'skill'), packageFiles = item.files.map((f: any) => ({ path: wail(f.path), data: readFileSync(join(source, wail(f.path))) })); checkSkillBundle(packageFiles, name); const existing = this.catalog(t.workspace).skills.find((s: any) => s.root === t.root && s.key === t.key); if (existing) { if (raw.overwrite !== true) throw new Error('Destination already exists; confirm overwrite'); this.guard(existing, existing.hash, t.allowLinks === true); await this.remove({ ...this.target(existing), expectedHash: existing.hash, allowLinks: true, confirm: true }) } const dest = join(this.locateRoot(t), t.key); mkdirSync(dirname(dest), { recursive: true }); renameSync(source, dest); return this.detail(t) }) }
  private locateRoot(t: Target): string { const root = this.roots(t.workspace).find(r => r.kind === t.root); if (!root) throw new Error('Skill root is unavailable'); return root.path }
  private now() { return { at: Date.now(), valid: true } }
  private sync(_call: {at:number;valid:boolean}) { void _call }
  private serial<T>(fn: () => Promise<T>): Promise<T> { const job = this.queued.then(fn); this.queued = job.catch(() => undefined); return job }
}
type SkillsLibrary = SkillsService

export const name='dsh-tingfeng-source-skills'
export const provide=['dshTingfengSkills']
export interface Config { dshHome?: string; agentsHome?: string; dataDir?: string; gateway?: Gateway }
/** Default network access for the market: only GitHub REST/raw and only GET. No install script is ever run. */
const githubGateway: Gateway = async (url, signal) => fetch(url, { method: 'GET', ...(signal === undefined ? {} : { signal }), headers: { accept: 'application/vnd.github+json, application/vnd.github.raw+json, */*', 'user-agent': 'dsh-tingfeng-source-skills' } })
/**
 * The descriptor lets the Starter show this Tools component beside the memory
 * components. It declares the `tools` role only: no Source, Strategy or
 * enhancement, so the Model View compiler ignores it.
 */
export const memoryPlugin = {
  apiVersion: 'dsh-tingfeng/plugin/v1' as const,
  packageName: name,
  label: { en: 'Skills manager', 'zh-CN': '技能管理' },
  description: { en: 'Manage local skills and a staged skill import. A Tools page, not a memory source.', 'zh-CN': '管理本地技能与暂存安装，是工具页，不是记忆来源。' },
  roles: ['tools' as const],
  provides: [{ id: 'tools.skills' }],
}
/**
 * Mount the local skill library as a Cordis service. This is a Tools
 * component: it registers no Source, contributes no prompt and never reaches a
 * Model View. The Host looks the service up on demand for its management RPC.
 */
export function apply(ctx: import('@deepseek-ai/cordis').Context, config: Config = {}): void {
  const profile = ctx.get('profileContext' as never) as { dir?: string } | undefined
  const dataDir = config.dataDir ?? (typeof profile?.dir === 'string' && profile.dir !== '' ? join(profile.dir, 'dsh-tingfeng-skills') : join(resolve(config.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')), 'dsh-tingfeng-skills'))
  const service = new SkillsService(dataDir, { ...(config.dshHome === undefined ? {} : { dshHome: config.dshHome }), ...(config.agentsHome === undefined ? {} : { agentsHome: config.agentsHome }) }, config.gateway ?? githubGateway)
  ctx.provide('dshTingfengSkills', service)
}

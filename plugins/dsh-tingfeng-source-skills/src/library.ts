import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import {
  archiveFiles, checkSkillBundle, parseSkill, repairSkillFrontmatter, safeArchivePath, setFrontmatterKey, validateContent,
  withPreservedSwitchBytes, hash, IGNORED_DIRECTORIES, PRIVATE_STATE_DIRECTORY, MAX_BUNDLE_BYTES, MAX_BUNDLE_FILES, MAX_RESOURCE_BYTES, MAX_SKILL_BYTES,
  type Gateway, type MarketItem, type Package, ROOTS, WRITABLE_ROOTS, type Root, type SkillRow,
} from './data.ts'
import { captureSwitchBaseline, type SwitchBaseline } from './frontmatter.ts'

export type { Gateway, MarketItem, Package, Root }
/** Where one live skill sits. `workspace` is the resolved project directory for project roots. */
export interface Target { root: Root; key: string; workspace?: string; allowLinks?: boolean }
export interface SkillResource { path: string; data: Buffer }
export interface LoadedSkill extends SkillRow { rootWritable: boolean; linked: boolean; files: Array<{ path: string; bytes: number; hash: string }>; versions: any[]; layout: 'bundle' | 'flat' }

const VERSION_LIMIT = 40
const PREVIEW_TTL_MS = 5 * 60_000
const PREVIEW_CACHE_MAX = 6

const now = () => new Date().toISOString()
const read = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim() || /[\0\r\n]/u.test(value)) throw new Error(name + ' must be a non-empty line of text')
  return value.trim()
}
const skillName = (value: string): string => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value) || value.length > 64) throw new Error('Skill names use lowercase letters, digits and hyphens')
  return value
}
const has = (p: string): boolean => {
  try { lstatSync(p); return true } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') return false
    throw e
  }
}
const wail = (v: string): string => {
  const s = safeArchivePath(v)
  if (s === undefined) throw new Error('Unsafe relative path: ' + String(v).slice(0, 128))
  return s
}
const obj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
const skipEntry = (name: string): boolean => IGNORED_DIRECTORIES.has(name) || name.startsWith('.') || name === PRIVATE_STATE_DIRECTORY
const isAbsent = (e: unknown): boolean => {
  const code = (e as NodeJS.ErrnoException | undefined)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}
/** Remove a file or directory, following no links. */
const removeAny = (path: string): void => { rmSync(path, { recursive: true, force: true }) }

export interface SkillRootListing { kind: Root; path: string; exists: boolean; writable: boolean; readonly: boolean; workspace?: string; skills: SkillRow[] }
export interface PreviewFileInfo { path: string; bytes: number; sha256: string; binary?: boolean; text?: string }

/**
 * Local management of the skills DSH itself loads. This class never registers a
 * Source, builds prompts or touches a Model View; the Host only calls it from
 * the management RPC channels.
 */
export class SkillsService {
  readonly homeDsh: string
  readonly homeAgents: string
  readonly customDirs: string[]
  readonly dataDir: string
  private queued: Promise<unknown> = Promise.resolve()
  private previewCache = new Map<string, { at: number; value: any }>()

  constructor(
    dataDir: string,
    private homes: { dshHome?: string; agentsHome?: string; customSkillDirs?: string[] } = {},
    private gateway?: Gateway,
  ) {
    this.homes = homes
    this.homeDsh = resolve(homes.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'))
    this.homeAgents = resolve(homes.agentsHome ?? process.env.DSH_AGENTS_HOME ?? join(homedir(), '.agents'))
    this.customDirs = (homes.customSkillDirs ?? []).filter((p): p is string => typeof p === 'string' && p.trim() !== '').map(p => resolve(p))
    this.dataDir = resolve(dataDir || join(this.homeDsh, 'dsh-tingfeng-skills'))
  }

  /**
   * Root order follows `@deepseek-ai/dsh-skill-filesystem`: project `.dsh`/`.agents`
   * roots (from the nearest ancestor holding `.git`, the workspace itself if none),
   * then `customSkillDirs`, then `~/.dsh/skills`, then `~/.agents/skills`. Bundled
   * roots belong to the Host installation and are not managed here.
   */
  roots(workspace?: string): Array<{ kind: Root; path: string; exists: boolean; writable: boolean; readonly: boolean; workspace?: string }> {
    const project = this.projectRoot(workspace)
    const entries: Array<{ kind: Root; path: string; writable: boolean; readonly: boolean; workspace?: string }> = [
      ...(project ? [
        { kind: 'project-dsh' as const, path: join(project, '.dsh', 'skills'), writable: true, readonly: false, workspace: project },
        { kind: 'project-agents' as const, path: join(project, '.agents', 'skills'), writable: true, readonly: false, workspace: project },
      ] : []),
      ...this.customDirs.map(path => ({ kind: 'custom' as const, path, writable: false, readonly: true })),
      { kind: 'user-dsh' as const, path: join(this.homeDsh, 'skills'), writable: true, readonly: false },
      { kind: 'user-agents' as const, path: join(this.homeAgents, 'skills'), writable: true, readonly: false },
    ]
    return entries.map(entry => ({ ...entry, exists: existsSync(entry.path), ...(entry.workspace === undefined ? {} : { workspace: entry.workspace }) }))
  }

  private projectRoot(workspace?: string): string | undefined {
    if (workspace === undefined || workspace.trim() === '') return undefined
    let current = resolve(workspace)
    const start = current
    while (!has(join(current, '.git'))) {
      const parent = dirname(current)
      if (parent === current) return start
      current = parent
    }
    return current
  }

  private target(raw: unknown): Target {
    if (!obj(raw)) throw new Error('Missing skill target')
    const root = WRITABLE_ROOTS.find(r => r === raw.root)
    if (root === undefined) {
      if (raw.root === 'custom') throw new Error('自定义技能目录来自其他组件的配置，本次管理只读展示，不能写入')
      throw new Error('Choose a valid skill root')
    }
    if (raw.workspace !== undefined && typeof raw.workspace !== 'string') throw new Error('Workspace must be text')
    const ws = raw.workspace?.trim()
    if (root.startsWith('project-') && !ws) throw new Error('Choose a workspace for a project skill')
    return { root, key: skillName(read(raw.key, 'key')), allowLinks: raw.allowLinks === true, ...(ws ? { workspace: resolve(ws) } : {}) }
  }

  private rootEntry(t: { root: Root; workspace?: string }) {
    const root = this.roots(t.workspace).find(r => r.kind === t.root)
    if (root === undefined) throw new Error('Skill root is unavailable')
    return root
  }

  private locate(raw: unknown) {
    const t = this.target(raw)
    if (!obj(raw)) throw new Error('Missing skill target')
    const root = this.rootEntry(t)
    const bundle = join(root.path, t.key)
    const flat = join(root.path, t.key + '.md')
    const bundleExists = has(bundle)
    const fileExists = has(flat)
    if (!bundleExists && !fileExists) throw new Error('Skill not found')
    if (bundleExists && fileExists) throw new Error('Both a bundle and Markdown file use the same name; choose another name to resolve the ambiguity')
    return { t, root, file: bundleExists ? join(bundle, 'SKILL.md') : flat, layout: bundleExists ? 'bundle' as const : 'flat' as const }
  }

  /** Resource files of one bundle: regular files only, skipping dependencies, caches, hidden entries and links. */
  private pathFiles(rootDir: string, prefix = '', visited = new Set<string>()): { files: string[]; truncated: boolean } {
    if (!has(rootDir)) return { files: [], truncated: false }
    let actual: string
    try { actual = realpathSync(rootDir) } catch { return { files: [], truncated: false } }
    if (visited.has(actual)) return { files: [], truncated: false }
    visited.add(actual)
    const result: string[] = []
    let truncated = false
    for (const e of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(rootDir, e.name)
      const r = prefix ? prefix + '/' + e.name : e.name
      if (r === 'SKILL.md') continue
      if (e.isSymbolicLink()) continue
      if (skipEntry(e.name)) continue
      if (e.isDirectory()) {
        const nested = this.pathFiles(p, r, new Set(visited))
        result.push(...nested.files)
        if (nested.truncated || result.length > MAX_BUNDLE_FILES) { truncated = true; break }
      } else if (e.isFile()) result.push(r)
      if (result.length > MAX_BUNDLE_FILES) { truncated = true; break }
    }
    return { files: result.slice(0, MAX_BUNDLE_FILES), truncated }
  }

  /** Public view of the library: every skill of every root in load order, plus problems DSH would also skip. */
  catalog(workspace?: string) {
    const roots: SkillRootListing[] = this.roots(workspace).map(r => ({ ...r, skills: [] as SkillRow[] }))
    const projects = workspace?.trim() ? this.projectRoot(workspace) : undefined
    const skills: SkillRow[] = []
    const problems: Array<{ root: string; key: string; path: string; reason: string }> = []
    for (const root of roots) {
      if (!root.exists) continue
      let rootLinked = false
      let rootLinkTarget: string | undefined
      try { rootLinked = lstatSync(root.path).isSymbolicLink(); if (rootLinked) rootLinkTarget = realpathSync(root.path) } catch { /* keep unlinked */ }
      for (const e of readdirSync(root.path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.name === '.system' && root.kind === 'user-dsh') continue
        if (skipEntry(e.name)) continue
        const abs = join(root.path, e.name)
        let isLink = false
        let target: ReturnType<typeof statSync> | undefined
        try {
          isLink = e.isSymbolicLink()
          target = isLink ? statSync(abs) : undefined
        } catch (error) {
          problems.push({ root: root.kind, key: e.name, path: abs, reason: isLink ? '链接目标不存在或无法访问' : (error instanceof Error ? error.message : String(error)) })
          continue
        }
        const isDir = target?.isDirectory() ?? e.isDirectory()
        if (!isDir && !e.name.endsWith('.md')) continue
        const key = isDir ? e.name : e.name.slice(0, -3)
        const file = isDir ? join(abs, 'SKILL.md') : abs
        try {
          skillName(key)
          if (root.skills.some(s => s.key === key)) throw new Error('Duplicate skill name in this root')
          const raw = readFileSync(file)
          const parsed = parseSkill(raw.toString('utf8'))
          if ('problem' in parsed) throw new Error(parsed.problem)
          const linked = isLink || rootLinked
          const resources = isDir ? this.pathFiles(abs).files : []
          const st = statSync(file)
          let resourcesBytes = 0
          let oversized = false
          for (const p of resources) {
            const size = statSync(join(abs, p)).size
            resourcesBytes += size
            if (size > MAX_RESOURCE_BYTES) oversized = true
          }
          const bytes = raw.length + resourcesBytes
          const blocked = linked ? 'Linked skill is read-only; enable editing the linked target first（链接技能默认只读，开启「允许修改链接指向的原文件」后才能修改）' : undefined
          const row: SkillRow = {
            key, name: parsed.skill.name, description: parsed.skill.description,
            root: root.kind, rootPath: root.path, path: file, layout: isDir ? 'bundle' : 'flat',
            hash: hash(raw), content: raw.toString('utf8'), bytes: raw.length, modifiedAt: st.mtime.toISOString(),
            invocation: parsed.skill.invocation, resources: resources.length,
            ...(bytes > MAX_BUNDLE_BYTES || raw.length > MAX_SKILL_BYTES || oversized ? { large: true } : {}),
            ...(linked ? { linked: true, readOnly: true, ...(isLink ? { linkTarget: (isDir ? realpathSync(abs) : realpathSync(file)) } : rootLinkTarget === undefined ? {} : { linkTarget: rootLinkTarget }) } : {}),
            ...(blocked === undefined ? {} : { blocked }),
            ...(root.readonly ? { readOnly: true } : {}),
            ...(root.workspace ? { workspace: root.workspace } : {}),
            ...(parsed.skill.whenToUse === undefined ? {} : { whenToUse: parsed.skill.whenToUse }),
          }
          root.skills.push(row)
          skills.push(row)
        } catch (error) {
          if (isAbsent(error)) continue
          problems.push({ root: root.kind, key, path: file, reason: error instanceof Error ? error.message : String(error) })
        }
      }
    }
    const rank = new Map<Root, number>(ROOTS.map((kind, index) => [kind, index]))
    for (const row of skills) {
      const winner = skills.find(x => x.name === row.name && rank.get(x.root as Root)! < rank.get(row.root as Root)!)
      if (winner) row.shadowedBy = winner.root + ':' + winner.key
    }
    return { roots, skills, problems }
  }

  private row(t: Target): SkillRow {
    const row = this.catalog(t.workspace).skills.find(x => x.root === t.root && x.key === t.key)
    if (!row) throw new Error('Skill not found')
    return row
  }

  private guard(row: SkillRow, expected: unknown, allowed: boolean): void {
    if (typeof expected !== 'string' || expected !== row.hash) throw new Error('Skill changed; reload before saving')
    if (row.blocked && !allowed) throw new Error(row.blocked)
  }

  private files(row: SkillRow): { dir: string; primary: Buffer; others: SkillResource[]; all: Array<{ path: string; data: Buffer }> } {
    const dir = row.layout === 'bundle' ? dirname(row.path) : row.rootPath
    const primary = readFileSync(row.path)
    const others: SkillResource[] = row.layout === 'bundle'
      ? this.pathFiles(dir).files.map(p => ({ path: p, data: readFileSync(join(dir, p)) }))
      : []
    return { dir, primary, others, all: [{ path: 'SKILL.md', data: primary }, ...others] }
  }

  /** User skills are global, so only project roots include the workspace in their storage key. */
  private versionRoot(t: Target): string {
    const scope = t.root === 'project-dsh' || t.root === 'project-agents' ? (t.workspace ?? '') : ''
    return join(this.dataDir, 'backups', hash(t.root + ':' + scope + ':' + t.key).slice(0, 24))
  }
  private versions(t: Target): any[] {
    const p = join(this.versionRoot(t), 'index.json')
    try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : [] } catch { return [] }
  }

  /**
   * Save one version snapshot before a change. A whole bundle above 16 MiB or
   * 1,024 files is refused; when the caller names the changed paths the snapshot
   * narrows to `SKILL.md` plus exactly those paths, so a large bundle can still
   * be edited and restored path by path. If even that scope is over the limit
   * the write stops before anything is changed.
   */
  private record(t: Target, reason: string, source: { primary: Buffer; others: SkillResource[] }, scope?: { changed: string[] }): any {
    let others = source.others
    let scoped: string[] | undefined
    let absent: string[] = []
    const fullBytes = source.primary.length + source.others.reduce((n, f) => n + f.data.length, 0)
    const fullCount = source.others.length + 1
    if (scope !== undefined && (fullBytes > MAX_BUNDLE_BYTES || fullCount > MAX_BUNDLE_FILES)) {
      const changed = new Set(scope.changed)
      others = source.others.filter(f => changed.has(f.path))
      scoped = [...changed].sort()
      absent = scoped.filter(p => !others.some(f => f.path === p))
    }
    const bytes = source.primary.length + others.reduce((n, f) => n + f.data.length, 0)
    const count = others.length + 1
    if (bytes > MAX_BUNDLE_BYTES || count > MAX_BUNDLE_FILES) {
      throw new Error(`本次改动需要备份的内容超过上限（16 MiB 或 1024 个文件，当前 ${bytes} 字节 / ${count} 个文件）；没有写入任何文件。请精简改动或拆分大文件后再保存`)
    }
    const dir = join(this.versionRoot(t), randomUUID())
    mkdirSync(join(dir, 'files'), { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), source.primary)
    for (const f of others) {
      const p = join(dir, 'files', f.path)
      mkdirSync(dirname(p), { recursive: true })
      writeFileSync(p, f.data)
    }
    const version: any = {
      id: basename(dir), at: now(), reason, hash: hash(source.primary), content: source.primary.toString('utf8'),
      files: others.map(f => f.path), bytes,
      ...(scoped === undefined ? {} : { scoped, absent }),
    }
    const versions = this.versions(t)
    const index = join(this.versionRoot(t), 'index.json')
    mkdirSync(dirname(index), { recursive: true })
    const temporary = index + '.' + randomUUID() + '.tmp'
    writeFileSync(temporary, JSON.stringify([version, ...versions].slice(0, VERSION_LIMIT)))
    renameSync(temporary, index)
    for (const old of versions.slice(VERSION_LIMIT - 1)) removeAny(join(this.versionRoot(t), old.id))
    return version
  }

  async overview(workspace?: string) {
    const snapshot = this.catalog(workspace)
    const dropContent = ({ content: _content, ...row }: SkillRow) => row
    return {
      ...snapshot,
      skills: snapshot.skills.map(dropContent),
      roots: snapshot.roots.map(root => ({ ...root, skills: root.skills.map(dropContent) })),
      trash: await this.trash(),
      limits: { skillBytes: MAX_SKILL_BYTES, resourceBytes: MAX_RESOURCE_BYTES, bundleBytes: MAX_BUNDLE_BYTES, bundleFiles: MAX_BUNDLE_FILES, packageFiles: 300, packageBytes: 12 * 1024 * 1024, packageFileBytes: MAX_RESOURCE_BYTES },
      dataDir: this.dataDir,
    }
  }

  async detail(raw: unknown, ws?: string) {
    const base = obj(raw) ? raw : {}
    const t = this.target({ ...base, ...(base.workspace === undefined && ws !== undefined ? { workspace: ws } : {}) })
    const { layout } = this.locate({ ...t, workspace: t.workspace })
    const row = this.catalog(t.workspace).skills.find(x => x.root === t.root && x.key === t.key)
    if (!row) throw new Error('Skill not found')
    const source = this.files(row)
    const rootWritable = !lstatSync(row.rootPath).isSymbolicLink() && row.root !== 'custom'
    const dir = row.layout === 'bundle' ? dirname(row.path) : row.rootPath
    return {
      ...row,
      rootWritable,
      linked: Boolean(row.linked),
      dir: row.layout === 'bundle' ? dir : row.rootPath,
      files: source.others.map(f => ({ path: f.path, bytes: f.data.length, hash: hash(f.data) })),
      versions: this.versions(t).map(v => ({
        ...v,
        content: existsSync(join(this.versionRoot(t), v.id, 'SKILL.md')) ? readFileSync(join(this.versionRoot(t), v.id, 'SKILL.md'), 'utf8') : '',
      })),
      layout,
    }
  }

  async save(raw: Record<string, any>) {
    if (!obj(raw)) throw new Error('Missing skill save payload')
    const t = this.target(raw)
    return this.serial(async () => {
      let text = raw.content === undefined ? undefined : repairSkillFrontmatter(String(raw.content))
      if (text !== undefined) validateContent(text)
      const existing = this.catalog(t.workspace).skills.find(x => x.root === t.root && x.key === t.key)
      if (existing === undefined) {
        if (text === undefined) throw new Error('Missing skill content')
        if (raw.expectedHash !== '' || raw.confirm !== true) throw new Error('Confirm creating the new skill')
        validateContent(text, t.key)
        const root = this.rootEntry(t)
        if (!root.writable) throw new Error('自定义技能目录只读，不能在此新建技能')
        const dest = join(root.path, t.key)
        if (has(dest) || has(dest + '.md')) throw new Error('Skill already exists')
        mkdirSync(dest, { recursive: true })
        writeFileSync(join(dest, 'SKILL.md'), text, { flag: 'wx' })
        this.clearSwitchBaseline(t)
        return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
      }
      const row = existing
      if (raw.expectedHash === '') throw new Error('Skill already exists in this root; load it to edit')
      this.guard(row, raw.expectedHash, t.allowLinks === true)
      if (row.root === 'custom') throw new Error('自定义技能目录只读，不能在此保存技能')
      const source = this.files(row)
      text ??= row.content
      const checked = validateContent(text)
      if (checked.name !== row.name) throw new Error(`请用改名功能修改技能名称（原名称 "${row.name}"，现在是 "${checked.name}"）`)
      const files = raw.files
      if (files !== undefined && !obj(files)) throw new Error('Files must be a path-to-base64 map')
      const patch: Array<[string, Buffer]> = []
      for (const [path, encoded] of Object.entries(files ?? {})) {
        const rel = wail(path)
        if (rel === 'SKILL.md' || rel.split('/').some(s => skipEntry(s) || s === PRIVATE_STATE_DIRECTORY)) throw new Error('Invalid editable path: ' + rel.slice(0, 120))
        if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded) || encoded.length > Math.ceil(MAX_RESOURCE_BYTES / 3) * 4 + 4) throw new Error('Resource must be bounded base64 text')
        const data = Buffer.from(encoded, 'base64')
        if (data.length > MAX_RESOURCE_BYTES) throw new Error(`单个资源文件不能超过 4 MiB：${rel.slice(0, 120)}`)
        if (encoded && !Buffer.from(encoded, 'base64').toString('base64').replace(/=+$/u, '').startsWith(encoded.replace(/=+$/u, ''))) throw new Error('Invalid base64 or file exceeds 4 MiB')
        if (has(join(source.dir, rel)) && lstatSync(join(source.dir, rel)).isSymbolicLink() && !t.allowLinks) throw new Error('Linked resource is read-only')
        patch.push([rel, data])
      }
      if (patch.length && row.layout !== 'bundle') throw new Error('Flat skills do not support resources; add a bundle first')
      if (checked.text === row.content && patch.length === 0) return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
      if (raw.confirm !== true) throw new Error('Confirm saving this skill')
      const changedPaths = patch.map(([p]) => p)
      this.record(t, 'edit', source, { changed: changedPaths })
      for (const [rel, data] of patch) {
        const p = join(source.dir, rel)
        mkdirSync(dirname(p), { recursive: true })
        writeFileSync(p, data)
      }
      if (checked.text !== row.content) {
        writeFileSync(row.path, checked.text)
        this.clearSwitchBaseline(t)
      }
      return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
    })
  }

  private switchStatePath(t: Target): string {
    const scope = t.root === 'project-dsh' || t.root === 'project-agents' ? (t.workspace ?? '') : ''
    return join(this.dataDir, 'state', 'switches', hash(t.root + ':' + scope + ':' + t.key).slice(0, 32) + '.json')
  }
  private switchBaseline(t: Target, current: string): SwitchBaseline {
    try {
      const saved = JSON.parse(readFileSync(this.switchStatePath(t), 'utf8')) as { baseline?: SwitchBaseline; lastHash?: string }
      if (saved && saved.baseline && saved.lastHash === hash(current)) return saved.baseline
    } catch { /* first toggle, or the file was edited elsewhere */ }
    const baseline = captureSwitchBaseline(current)
    this.saveSwitchBaseline(t, baseline, current)
    return baseline
  }
  private saveSwitchBaseline(t: Target, baseline: SwitchBaseline, content: string): void {
    const path = this.switchStatePath(t)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ baseline, lastHash: hash(content) }))
  }
  private clearSwitchBaseline(t: Target): void { try { rmSync(this.switchStatePath(t), { force: true }) } catch { /* absent */ } }

  /**
   * Toggle DSH's two native invocation switches by rewriting only those
   * frontmatter lines (`disable-model-invocation`, `user-invocable`). The first
   * toggle remembers the original lines; returning to the original state
   * restores the file byte for byte. No other skill is restricted.
   */
  async switchInvocation(raw: Record<string, any>) {
    const t = this.target(raw)
    return this.serial(async () => {
      const row = this.row(t)
      this.guard(row, raw.expectedHash, t.allowLinks === true)
      if (typeof raw.modelInvocable !== 'boolean' || typeof raw.userInvocable !== 'boolean') throw new Error('Model and user switches must be booleans')
      if (raw.confirm !== true) throw new Error('Confirm changing invocation switches')
      const baseline = this.switchBaseline(t, row.content)
      const content = withPreservedSwitchBytes(row.content, { modelInvocable: raw.modelInvocable, userInvocable: raw.userInvocable }, baseline)
      if (content === row.content) return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
      validateContent(content, row.name)
      this.record(t, 'invocation', this.files(row))
      writeFileSync(row.path, content)
      this.saveSwitchBaseline(t, baseline, content)
      return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
    })
  }

  async rollback(raw: Record<string, any>) {
    const t = this.target(raw)
    return this.serial(async () => {
      const row = this.row(t)
      this.guard(row, raw.expectedHash, t.allowLinks === true)
      const versions = this.versions(t)
      const v = versions.find(x => x.id === raw.versionId)
      if (!v) throw new Error('Version not found for this skill')
      validateContent(v.content, row.name)
      const source = this.files(row)
      const recorded: string[] = Array.isArray(v.files) ? v.files : []
      const absent: string[] = Array.isArray(v.absent) ? v.absent : []
      this.record(t, 'before rollback', source, { changed: [...recorded, ...absent] })
      const versionDir = join(this.versionRoot(t), v.id)
      for (const p of recorded) {
        const rel = wail(p)
        const stored = join(versionDir, 'files', rel)
        if (!existsSync(stored)) throw new Error('旧版本的附带文件快照缺失：' + rel.slice(0, 120) + '；回滚已停止，技能文件没有改动')
        const target = join(source.dir, rel)
        if (has(target) && lstatSync(target).isSymbolicLink() && !t.allowLinks) throw new Error('Linked resource is read-only')
        const data = readFileSync(stored)
        if (data.length > MAX_RESOURCE_BYTES) throw new Error('旧版本里的附带文件超过 4 MiB 上限')
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, data)
      }
      for (const p of absent) {
        const rel = wail(p)
        const target = join(source.dir, rel)
        if (!has(target)) continue
        if (lstatSync(target).isSymbolicLink()) continue
        removeAny(target)
      }
      if (v.content !== row.content || !has(row.path)) writeFileSync(row.path, v.content)
      this.clearSwitchBaseline(t)
      return this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
    })
  }

  /** Rename a directory-bundle skill: directory name plus frontmatter `name`. Without `confirm` this returns the preview only. */
  async rename(raw: Record<string, any>) {
    const t = this.target(raw)
    const name = skillName(read(raw.nextName, 'nextName'))
    const base = this.locate(t)
    const row = this.row(t)
    this.guard(row, raw.expectedHash, t.allowLinks === true)
    if (name === row.key) throw new Error('New name equals current name')
    if (base.layout !== 'bundle') throw new Error('Only bundle skills can be renamed')
    if (row.linked) throw new Error('链接技能不能改名（改名需要移动目录，会破坏链接）')
    const dest = join(base.root.path, name)
    if (has(dest) || has(dest + '.md') || this.catalog(t.workspace).skills.some(x => x.root === t.root && x.name === name)) throw new Error('Another skill uses that name')
    const after = repairSkillFrontmatter(setFrontmatterKey(row.content, 'name', name))
    validateContent(after, name)
    const from = dirname(row.path)
    const changes = [
      { kind: 'move-directory', from, to: dest },
      { kind: 'update-frontmatter', path: row.path, field: 'name', before: row.name, after: name },
      { kind: 'update-path', from: row.path, to: join(dest, 'SKILL.md') },
    ]
    const expectedHash = row.hash
    if (raw.confirm !== true) return { from: row.key, to: name, changes, expectedHash }
    return this.serial(async () => {
      const row2 = this.row(t)
      this.guard(row2, raw.expectedHash, t.allowLinks === true)
      const from2 = dirname(row2.path)
      const dest2 = join(base.root.path, name)
      if (has(dest2) || has(dest2 + '.md')) throw new Error('Destination now exists')
      this.record(t, 'rename', this.files(row2))
      const oldVersionRoot = this.versionRoot(t)
      renameSync(from2, dest2)
      try {
        writeFileSync(join(dest2, 'SKILL.md'), after)
        const targetVersionRoot = this.versionRoot({ ...t, key: name })
        if (existsSync(oldVersionRoot) && !existsSync(targetVersionRoot)) renameSync(oldVersionRoot, targetVersionRoot)
        else if (existsSync(oldVersionRoot)) removeAny(oldVersionRoot)
        this.clearSwitchBaseline(t)
        return {
          ...await this.detail({ root: t.root, key: name, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) }),
          changes,
        }
      } catch (error) {
        try { if (!has(from2) && has(dest2)) renameSync(dest2, from2) } catch { /* keep original error */ }
        throw error
      }
    })
  }

  private async trashDir(workspace?: string): Promise<any[]> {
    const path = join(this.dataDir, 'trash')
    if (!has(path)) return []
    const list: any[] = []
    for (const id of readdirSync(path).sort()) {
      const dir = join(path, id)
      try {
        const m = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))
        if (!m || typeof m.id !== 'string' || !has(join(dir, 'skill'))) continue
        if (workspace !== undefined && m.workspace !== workspace) continue
        list.push(m)
      } catch { /* unreadable entry is not listed */ }
    }
    return list
  }

  async trash(): Promise<any[]> {
    return Promise.all((await this.trashDir()).map(async m => {
      const skill = join(this.dataDir, 'trash', m.id, 'skill')
      let bytes = 0
      try {
        if (statSync(skill).isDirectory()) {
          bytes = readdirSync(skill, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).reduce((n, e) => n + statSync(join(e.parentPath, e.name)).size, 0)
        } else bytes = statSync(skill).size
      } catch { /* entry vanished concurrently */ }
      return { ...m, bytes }
    }))
  }

  /** Move a skill into the owned Trash folder, after recording a version snapshot. */
  async remove(raw: Record<string, any>) {
    return this.serial(async () => this.removeNow(raw))
  }

  private async removeNow(raw: Record<string, any>) {
    {
      const t = this.target(raw)
      const row = this.row(t)
      this.guard(row, raw.expectedHash, t.allowLinks === true)
      if (raw.confirm !== true) throw new Error('Confirm moving this skill into the Trash')
      this.record(t, 'before trash', this.files(row))
      const id = 'trash-' + randomUUID()
      const dir = join(this.dataDir, 'trash', id)
      const data = this.files(row)
      mkdirSync(join(dir, 'skill'), { recursive: true })
      for (const f of data.all) {
        const p = join(dir, 'skill', f.path)
        mkdirSync(dirname(p), { recursive: true })
        writeFileSync(p, f.data)
      }
      const originalPath = row.layout === 'bundle' ? dirname(row.path) : row.path
      const meta = {
        id, name: row.name, key: row.key, root: row.root, rootPath: row.rootPath, at: now(), originalPath,
        layout: row.layout, ...(row.workspace === undefined ? {} : { workspace: row.workspace }),
      }
      writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta))
      removeAny(originalPath)
      return meta
    }
  }

  async restorePreview(raw: Record<string, any>) {
    if (!obj(raw)) throw new Error('Missing Trash entry')
    const workspace = typeof raw.workspace === 'string' ? raw.workspace : undefined
    const row = (await this.trashDir(workspace)).find(x => x.id === raw.id)
    if (!row) throw new Error('Trash entry not found')
    const available = this.roots(typeof raw.workspace === 'string' ? raw.workspace : row.workspace).some(r => r.path === row.rootPath)
    if (!available) throw new Error('Original skill root is unavailable')
    if (raw.root !== undefined && this.roots(typeof raw.workspace === 'string' ? raw.workspace : row.workspace).find(r => r.kind === raw.root)?.path !== row.rootPath) {
      throw new Error('Moving between roots is not supported')
    }
    const key = skillName(typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : row.key)
    const target = join(row.rootPath, key + (row.layout === 'flat' ? '.md' : ''))
    return {
      ...row, key, target, conflict: has(target),
      changes: [
        { kind: 'restore', from: raw.id, to: target },
        ...(key === row.key || row.layout === 'flat' ? [] : [{ kind: 'update-frontmatter', path: 'SKILL.md', field: 'name', before: row.key, after: key }]),
      ],
    }
  }

  async restoreTrash(raw: Record<string, any>) {
    return this.serial(async () => {
      if (raw.confirm !== true) throw new Error('Confirm restoring to the reviewed location')
      const plan = await this.restorePreview(raw)
      if (plan.conflict) throw new Error('Restore destination already exists')
      const entryDir = join(this.dataDir, 'trash', plan.id)
      const source = join(entryDir, 'skill')
      if (plan.layout === 'bundle') {
        const current = readFileSync(join(source, 'SKILL.md'), 'utf8')
        validateContent(current)
        const next = repairSkillFrontmatter(setFrontmatterKey(current, 'name', plan.key))
        validateContent(next, plan.key)
        if (next !== current) writeFileSync(join(source, 'SKILL.md'), next)
      }
      mkdirSync(dirname(plan.target), { recursive: true })
      try { renameSync(source, plan.target) } catch { cpSync(source, plan.target, { recursive: true, errorOnExist: true }); removeAny(source) }
      removeAny(entryDir)
      return { ...plan, path: plan.target, moved: true }
    })
  }

  async purgeTrash(raw: Record<string, any>) {
    return this.serial(async () => {
      if (raw.confirm !== true) throw new Error('Confirm permanent deletion')
      const item = (await this.trashDir()).find(x => x.id === raw.id)
      if (!item) throw new Error('Trash entry not found')
      const dir = join(this.dataDir, 'trash', item.id)
      const r = relative(this.dataDir, dir)
      if (r.startsWith('..') || r.includes(sep + '..' + sep)) throw new Error('Invalid trash reference')
      removeAny(dir)
      return { purged: item.id }
    })
  }

  async emptyTrash(raw: Record<string, any>) {
    return this.serial(async () => {
      if (raw.confirm !== true) throw new Error('Confirm clearing the Trash')
      const list = await this.trashDir()
      for (const item of list) {
        const dir = join(this.dataDir, 'trash', item.id)
        const r = relative(this.dataDir, dir)
        if (r.startsWith('..') || r.includes(sep + '..' + sep)) continue
        removeAny(dir)
      }
      return { purged: list.length }
    })
  }

  async file(raw: unknown, path: string) {
    const row = await this.detail(raw)
    const rel = wail(path)
    if (rel === 'SKILL.md') return { path: 'SKILL.md', content: row.content, bytes: Buffer.byteLength(row.content) }
    if (!row.files.some(f => f.path === rel)) throw new Error('Resource not found')
    const found = join(row.dir, rel)
    if (lstatSync(found).isSymbolicLink()) throw new Error('Linked resource is read-only')
    const st = statSync(found)
    if (st.size > MAX_RESOURCE_BYTES) throw new Error('File exceeds 4 MiB')
    const data = readFileSync(found)
    if (data.subarray(0, Math.min(data.length, 8192)).includes(0)) return { path: rel, content: '', bytes: data.length, binary: true }
    return { path: rel, content: data.toString('utf8'), bytes: data.length }
  }

  async market(query?: string) {
    const { officialCatalog } = await import('./official.ts')
    const items = officialCatalog()
    const needle = (query ?? '').trim().toLowerCase()
    return {
      items: needle === '' ? items : items.filter(s => `${s.name} ${(s as any).title ?? ''} ${s.description} ${s.repository} ${s.tags.join(' ')}`.toLowerCase().includes(needle)),
      total: items.length,
      notice: '第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。',
    }
  }

  private notesFor(files: Package[]) {
    return files.map(f => {
      const text = f.path === 'SKILL.md' ? f.data.toString('utf8') : previewTextOf(f.path, f.data)
      const binary = text === undefined
      return {
        path: f.path, bytes: f.data.length, sha256: hash(f.data),
        ...(text === undefined ? (binary ? { binary: true } : {}) : { text }),
      }
    })
  }

  private parseSpec(raw: Record<string, any>): { spec: any; key: string } {
    if (typeof raw.id === 'string' && raw.id.trim() !== '') {
      return { spec: { id: raw.id.trim() }, key: 'id:' + raw.id.trim() }
    }
    if (typeof raw.archive === 'string' && raw.archive.trim() !== '') {
      const digest = hash(raw.archive)
      return { spec: { archive: raw.archive }, key: 'archive:' + digest + ':' + String(raw.name ?? '') }
    }
    if (typeof raw.localArchive === 'string' && raw.localArchive.trim() !== '') {
      return { spec: { localArchive: raw.localArchive.trim() }, key: 'localArchive:' + raw.localArchive.trim() }
    }
    if (typeof raw.localPath === 'string' && raw.localPath.trim() !== '') {
      return { spec: { localPath: raw.localPath.trim() }, key: 'localPath:' + raw.localPath.trim() }
    }
    if (typeof raw.repo === 'string' && raw.repo.trim() !== '') {
      const parsed = parseRepositorySpec(raw.repo, typeof raw.ref === 'string' ? raw.ref : undefined, typeof raw.path === 'string' ? raw.path : '')
      const spec = { repo: parsed.repository, ...(parsed.ref === undefined ? {} : { ref: parsed.ref }), ...(parsed.path === undefined ? {} : { path: parsed.path }), ...(typeof raw.name === 'string' && raw.name !== '' ? { name: raw.name } : {}) }
      return { spec, key: 'repo:' + JSON.stringify([spec.repo.toLowerCase(), spec.ref ?? '', spec.path ?? '', spec.name ?? '']) }
    }
    throw new Error('请输入 GitHub 仓库（owner/repo）、内置精选编号，或选择本地压缩包 / 目录')
  }

  private cached(key: string): any | undefined {
    const hit = this.previewCache.get(key)
    if (!hit) return undefined
    if (Date.now() - hit.at > PREVIEW_TTL_MS) { this.previewCache.delete(key); return undefined }
    return hit.value
  }
  private remember(key: string, value: any): void {
    if (this.previewCache.size >= PREVIEW_CACHE_MAX) {
      const oldest = [...this.previewCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (oldest) this.previewCache.delete(oldest[0])
    }
    this.previewCache.set(key, { at: Date.now(), value })
  }

  /**
   * Fetch one skill package into memory only and return its complete SKILL.md
   * text, file list and readable supporting files. Nothing is written to any
   * skill root here.
   */
  async preview(raw: Record<string, any>, signal?: AbortSignal) {
    if (!obj(raw)) throw new Error('Missing preview payload')
    const { spec, key } = this.parseSpec(raw)
    const cached = this.cached(key)
    let base: any
    if (cached !== undefined) base = cached
    else {
      base = await this.fetchPreview(spec, signal)
      this.remember(key, base)
    }
    const name = skillName(base.name)
    const existing = this.catalog().skills.find(s => s.name === name && s.root === 'user-dsh')
    return { ...base, name, existing: existing ? { root: existing.root, key: existing.key, hash: existing.hash } : null }
  }

  private async fetchPreview(spec: Record<string, any>, signal?: AbortSignal): Promise<any> {
    let files: Package[]
    let repository = ''
    let ref: string | undefined
    let path = ''
    let source = ''
    if (spec.archive !== undefined) {
      if (spec.archive.length > Math.ceil(MAX_BUNDLE_BYTES / 3) * 4 + 1024) throw new Error('压缩包超过 16 MiB 上限')
      files = archiveFiles(Buffer.from(spec.archive, 'base64'))
      source = 'archive'
    } else if (spec.localArchive !== undefined) {
      const stat = statSync(spec.localArchive)
      if (!stat.isFile()) throw new Error('本地压缩包路径不是文件')
      if (stat.size > MAX_BUNDLE_BYTES) throw new Error('压缩包超过 16 MiB 上限')
      files = archiveFiles(readFileSync(spec.localArchive))
      source = 'local-archive:' + basename(spec.localArchive)
    } else if (spec.localPath !== undefined) {
      files = this.directoryFiles(spec.localPath)
      source = 'local-directory:' + basename(spec.localPath)
      files = unwrapSingleTopFolder(files)
    } else {
      const fetched = await this.fetchGithub(spec, signal)
      files = fetched.files
      repository = fetched.repository
      ref = fetched.ref
      path = fetched.path
      source = fetched.source
    }
    const main = files.find(f => f.path === 'SKILL.md')
    if (!main) throw new Error('技能包缺少顶层 SKILL.md')
    const parsed = parseSkill(main.data.toString('utf8'))
    if ('problem' in parsed) throw new Error(parsed.problem)
    const name = skillName(parsed.skill.name)
    const checked = checkSkillBundle(files, name)
    return {
      name, description: parsed.skill.description, repository, ref: ref ?? '', path, source,
      files: this.notesFor(checked), content: main.data.toString('utf8'),
      packages: checked, notice: '第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。',
    }
  }

  private directoryFiles(root: string): Package[] {
    const base = resolve(root)
    let stat
    try { stat = statSync(base) } catch { throw new Error('本地目录不存在：' + root) }
    if (!stat.isDirectory()) throw new Error('本地路径不是目录：' + root)
    const files: Package[] = []
    let total = 0
    const visit = (dir: string, prefix: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.isSymbolicLink()) throw new Error('本地目录里包含链接，暂不支持：' + (prefix ? prefix + '/' : '') + e.name)
        if (skipEntry(e.name)) continue
        const full = join(dir, e.name)
        const rel = prefix ? prefix + '/' + e.name : e.name
        if (e.isDirectory()) { visit(full, rel); continue }
        if (!e.isFile()) continue
        if (files.length >= 300) throw new Error('技能包最多 300 个文件')
        const size = statSync(full).size
        if (size > MAX_RESOURCE_BYTES) throw new Error('单个文件最大 4 MiB：' + rel.slice(0, 120))
        total += size
        if (total > 12 * 1024 * 1024) throw new Error('技能包总大小超过 12 MiB 上限')
        files.push({ path: rel, data: readFileSync(full) })
      }
    }
    visit(base, '')
    if (files.length === 0) throw new Error('本地目录是空的')
    return files
  }

  private async fetchGithub(spec: Record<string, any>, signal?: AbortSignal): Promise<{ files: Package[]; repository: string; ref: string; path: string; source: string }> {
    const { officialCatalog } = await import('./official.ts')
    const item = typeof spec.id === 'string' ? officialCatalog().find(s => s.id === spec.id) : undefined
    if (typeof spec.id === 'string' && item === undefined) throw new Error('没有找到这个精选技能')
    const repository = spec.repo ?? item?.repository
    if (typeof repository !== 'string' || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) {
      throw new Error('请输入公开的 GitHub 仓库（owner/repo）或选择内置精选技能')
    }
    if (typeof this.gateway !== 'function') throw new Error('No gateway')
    const ref = String(spec.ref ?? item?.ref ?? 'main')
    if (!/^[A-Za-z0-9_./-]{1,120}$/u.test(ref) || ref.split('/').some(p => p === '..' || p === '.' || p === '')) throw new Error('Invalid branch or tag')
    const match = /github\.com\/([^/]+)\/([^/]+)/u.exec(repository)!
    const owner = match[1]!
    const repo = match[2]!
    const connect = async (url: string): Promise<Buffer> => {
      let r
      try { r = await (this.gateway as Gateway)(url, signal) } catch (error) {
        if ((error as any)?.name === 'AbortError') throw new Error('已取消')
        throw new Error('无法连接技能来源：' + (error instanceof Error ? error.message : String(error)))
      }
      if (!r.ok || r.status !== 200) throw new Error('技能仓库返回 HTTP ' + r.status + '（' + url.slice(0, 120) + '）')
      const data = Buffer.from(await r.arrayBuffer())
      if (data.length > MAX_BUNDLE_BYTES) throw new Error('技能包下载超过 16 MiB 上限')
      return data
    }
    const tree = JSON.parse((await connect(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`)).toString('utf8'))
    if (!Array.isArray(tree?.tree) || tree.truncated) throw new Error('仓库文件列表不完整（被 GitHub 截断），无法安全预览')
    const blobs = tree.tree.filter((e: any) => e?.type === 'blob' && typeof e.path === 'string') as Array<{ path: string }>
    const paths = blobs.filter(e => e.path.endsWith('/SKILL.md')).map(e => e.path.slice(0, -'/SKILL.md'.length))
    if (blobs.some(e => e.path === 'SKILL.md')) paths.unshift('')
    const wanted = item?.path ?? spec.path ?? ''
    if (paths.length === 0) throw new Error('这个仓库里没有 SKILL.md')
    let chosen = String(wanted).replace(/^\/+|\/+$/gu, '')
    if (chosen === '') {
      if (paths.includes('')) chosen = ''
      else if (paths.length === 1) chosen = paths[0]!
      else throw new Error('仓库里有多个技能目录，请把仓库地址写成 owner/repo/子目录 或在 path 中指定：' + paths.slice(0, 8).join('、'))
    }
    if (!paths.includes(chosen)) throw new Error('这个目录里没有 SKILL.md：' + (chosen || '(仓库根目录)'))
    const prefix = chosen ? chosen + '/' : ''
    const entries = blobs.filter(e => e.path.startsWith(prefix))
    if (entries.length === 0 || entries.length > 300) throw new Error(`技能包必须包含 1–300 个文件（当前 ${entries.length} 个）`)
    const files: Package[] = []
    let total = 0
    const encodedRef = ref.split('/').map(encodeURIComponent).join('/')
    for (const entry of entries) {
      const rel = entry.path.slice(prefix.length)
      if (safeArchivePath(rel) === undefined) throw new Error('仓库返回了不安全的路径：' + entry.path.slice(0, 120))
      if (rel.split('/').some(segment => IGNORED_DIRECTORIES.has(segment) || segment === PRIVATE_STATE_DIRECTORY)) throw new Error('技能目录里包含依赖、缓存或版本控制目录：' + rel.slice(0, 120))
      const bytes = await connect(`https://raw.githubusercontent.com/${owner}/${repo}/${encodedRef}/${entry.path.split('/').map(encodeURIComponent).join('/')}`)
      total += bytes.length
      if (bytes.length > MAX_RESOURCE_BYTES) throw new Error('单个文件最大 4 MiB：' + rel.slice(0, 120))
      if (total > 12 * 1024 * 1024) throw new Error('技能包总大小超过 12 MiB 上限')
      files.push({ path: rel, data: bytes })
    }
    return { files, repository: 'https://github.com/' + owner + '/' + repo, ref, path: chosen, source: repository.replace(/\/+$/u, '') + (chosen ? '/' + chosen : '') }
  }

  /**
   * Download a reviewed package into this plugin's own staging directory
   * (`<dataDir>/staged/<id>`). Staging is never under a DSH skill root, so the
   * model cannot see it until the person confirms installation.
   */
  async stagePackage(raw: Record<string, any>, signal?: AbortSignal) {
    if (raw.confirm !== true) throw new Error('Review and confirm the downloaded files before staging')
    return this.serial(async () => {
      const p = await this.preview(raw, signal)
      const files = p.packages as Package[]
      checkSkillBundle(files, p.name)
      const id = 'stage-' + randomUUID()
      const dir = join(this.dataDir, 'staged', id)
      for (const f of files) {
        const dest = join(dir, 'skill', f.path)
        mkdirSync(dirname(dest), { recursive: true })
        writeFileSync(dest, f.data)
      }
      const manifest = {
        id, name: p.name, source: p.source, description: p.description, repository: p.repository,
        ref: p.ref, path: p.path, files: p.files, content: p.content, at: now(),
        notice: p.notice, existing: p.existing, target: 'user-dsh',
      }
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
      return manifest
    })
  }

  async staged(): Promise<any[]> {
    const path = join(this.dataDir, 'staged')
    if (!has(path)) return []
    return readdirSync(path).flatMap(id => {
      const dir = join(path, id)
      try {
        const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
        if (!manifest || typeof manifest.id !== 'string' || !has(join(dir, 'skill'))) return []
        const key = skillName(manifest.name)
        const existing = this.catalog().skills.find(s => s.name === key && s.root === 'user-dsh')
        return [{ ...manifest, existing: existing ? { root: existing.root, key: existing.key, hash: existing.hash } : null }]
      } catch { return [] }
    }).sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }

  async stagedFile(raw: Record<string, any>, file = 'SKILL.md') {
    const item = (await this.staged()).find(x => x.id === raw.id)
    if (!item) throw new Error('Staged package not found')
    const p = wail(file)
    if (!item.files.some((f: any) => f.path === p)) throw new Error('File was not staged')
    const full = join(this.dataDir, 'staged', item.id, 'skill', p)
    const stat = statSync(full)
    if (stat.size > MAX_RESOURCE_BYTES) throw new Error('File exceeds 4 MiB')
    const data = readFileSync(full)
    if (data.subarray(0, Math.min(data.length, 8192)).includes(0)) return { path: p, content: '', bytes: data.length, binary: true }
    return { path: p, content: data.toString('utf8'), bytes: data.length }
  }

  /** Delete one staged package without installing it. */
  async discardStaged(raw: Record<string, any>) {
    return this.serial(async () => {
      const id = typeof raw?.id === 'string' ? raw.id : ''
      if (!/^stage-[a-f0-9-]{8,64}$/u.test(id)) throw new Error('Invalid staged package ID')
      const dir = join(this.dataDir, 'staged', id)
      const rel = relative(join(this.dataDir, 'staged'), dir)
      if (rel !== id) throw new Error('Invalid staged package ID')
      if (!has(dir)) throw new Error('Staged package not found')
      removeAny(dir)
      return { discarded: id }
    })
  }

  /**
   * Confirm one staged package into a writable skill root by plain file copy
   * (`cpSync`, never a package manager and never an install script). An existing
   * same-name skill in the destination is backed up to history and the Trash
   * first and needs the explicit `overwrite: true` confirmation. After copying,
   * every file and the frontmatter are checked; a failed check removes the copy.
   */
  async installStaged(raw: Record<string, any>) {
    if (raw.confirm !== true) throw new Error('Confirm the selected package and installation directory')
    return this.serial(async () => {
      const item = (await this.staged()).find(x => x.id === raw.id)
      if (!item) throw new Error('Staged package not found')
      const name = skillName(item.name)
      const rootChoice = raw.root === undefined || raw.root === '' ? 'user-dsh' : raw.root
      const workspace = typeof raw.workspace === 'string' && raw.workspace.trim() !== '' ? raw.workspace : item.workspace
      const t = this.target({ root: rootChoice, key: name, allowLinks: raw.allowLinks === true, ...(workspace ? { workspace } : {}) })
      const source = join(this.dataDir, 'staged', item.id, 'skill')
      const stagedFiles: Package[] = item.files.map((f: any) => ({ path: wail(f.path), data: readFileSync(join(source, wail(f.path))) }))
      checkSkillBundle(stagedFiles, name)
      for (const f of item.files) {
        if (hash(readFileSync(join(source, wail(f.path)))) !== f.sha256) throw new Error('暂存区里的文件已与预览时不一致：' + String(f.path).slice(0, 120) + '，请重新下载到暂存区')
      }
      const existing = this.catalog(t.workspace).skills.find(s => s.root === t.root && s.key === t.key)
      let replaced: string | undefined
      if (existing) {
        if (raw.overwrite !== true) throw new Error('目标目录已有同名技能；确认覆盖（现有技能会先存入历史备份和回收站）后才能安装')
        this.guard(existing, existing.hash, t.allowLinks === true)
        const moved = await this.removeNow({ root: existing.root, key: existing.key, expectedHash: existing.hash, allowLinks: true, confirm: true, ...(existing.workspace === undefined ? {} : { workspace: existing.workspace }) })
        replaced = moved.id
      }
      const rootEntry = this.rootEntry(t)
      if (!rootEntry.writable) throw new Error('自定义技能目录只读，不能安装技能')
      const dest = join(rootEntry.path, t.key)
      if (has(dest) || has(dest + '.md')) throw new Error('Destination already exists')
      mkdirSync(rootEntry.path, { recursive: true })
      try {
        cpSync(source, dest, { recursive: true, errorOnExist: true, force: false })
      } catch (error) {
        removeAny(dest)
        throw new Error('复制技能文件失败：' + (error instanceof Error ? error.message : String(error)))
      }
      try {
        this.verifyInstalled(dest, name, stagedFiles)
      } catch (error) {
        removeAny(dest)
        throw error
      }
      removeAny(join(this.dataDir, 'staged', item.id))
      this.clearSwitchBaseline(t)
      const detail = await this.detail({ root: t.root, key: t.key, ...(t.workspace === undefined ? {} : { workspace: t.workspace }) })
      return { ...detail, installed: { name, root: rootEntry.kind, path: dest, bytes: stagedFiles.reduce((n, f) => n + f.data.length, 0), files: stagedFiles.length, ...(replaced === undefined ? {} : { replacedTrashId: replaced }) } }
    })
  }

  private verifyInstalled(dest: string, name: string, expected: Package[]): void {
    for (const f of expected) {
      const target = join(dest, wail(f.path))
      if (!has(target) || !lstatSync(target).isFile()) throw new Error('安装后缺少文件：' + f.path.slice(0, 120))
      if (hash(readFileSync(target)) !== hash(f.data)) throw new Error('安装后的文件内容不一致：' + f.path.slice(0, 120))
    }
    validateContent(readFileSync(join(dest, 'SKILL.md')), name)
    const installed = this.pathFiles(dest).files
    if (installed.length !== expected.filter(f => f.path !== 'SKILL.md').length) throw new Error('安装后的附带文件数量不一致')
  }

  private locateRoot(t: Target): string {
    const root = this.roots(t.workspace).find(r => r.kind === t.root)
    if (!root) throw new Error('Skill root is unavailable')
    return root.path
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.queued.then(fn)
    this.queued = job.catch(() => undefined)
    return job
  }
}

function previewTextOf(path: string, data: Buffer): string | undefined {
  if (data.length > 256 * 1024) return undefined
  if (data.subarray(0, Math.min(data.length, 8192)).includes(0)) return undefined
  return data.toString('utf8')
}

function unwrapSingleTopFolder(files: Package[]): Package[] {
  if (files.some(f => f.path === 'SKILL.md')) return files
  const tops = new Set(files.map(f => f.path.split('/')[0]!))
  const top = [...tops][0]
  if (tops.size !== 1 || !top) return files
  if (!files.every(f => f.path.startsWith(top + '/')) || !files.some(f => f.path === top + '/SKILL.md')) return files
  return files.map(f => ({ ...f, path: f.path.slice(top.length + 1) }))
}

/** `owner/repo`, `https://github.com/owner/repo`, optional `/tree/<ref>/<path>` or `owner/repo/<path>` shorthand. */
export function parseRepositorySpec(input: string, ref?: string, path?: string): { repository: string; ref?: string; path?: string } {
  let text = String(input ?? '').trim()
  text = text.replace(/^git@github\.com:/iu, '').replace(/^https?:\/\/(?:www\.)?github\.com\//iu, '').replace(/\.git$/iu, '').replace(/\/+$/u, '')
  const parts = text.split('/').filter(s => s !== '')
  if (parts.length < 2) throw new Error('请输入 GitHub 仓库地址（owner/repo 或 https://github.com/owner/repo）')
  const [owner, repo, ...rest] = parts
  if (!/^[A-Za-z0-9_.-]+$/u.test(owner!) || !/^[A-Za-z0-9_.-]+$/u.test(repo!)) throw new Error('Invalid GitHub repository')
  let refOut = ref
  let pathOut = path
  if (rest.length > 0) {
    if (rest[0] === 'tree' || rest[0] === 'blob') {
      const tail = rest.slice(1)
      if (tail.length > 0 && (refOut === undefined || refOut === '')) refOut = tail[0]
      const p = tail.slice(1).join('/')
      if (p !== '' && (pathOut === undefined || pathOut === '')) pathOut = p
    } else if (pathOut === undefined || pathOut === '') {
      pathOut = rest.join('/')
    }
  }
  return {
    repository: `https://github.com/${owner}/${repo}`,
    ...(refOut === undefined || refOut === '' ? {} : { ref: refOut }),
    ...(pathOut === undefined || pathOut === '' ? {} : { path: pathOut }),
  }
}

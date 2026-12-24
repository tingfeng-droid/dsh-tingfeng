import { deflateRawSync } from 'node:zlib'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SkillsService, archiveFiles, checkSkillBundle, editableResourcePath, officialCatalog, parseRepositorySpec, readPackage, repairSkillFrontmatter, safeArchivePath, validateContent,
  type Gateway, type Package,
} from '../src/index.ts'

function fixture(extra: { gateway?: Gateway; custom?: string[] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tf-skills-'))
  const dshHome = join(root, 'dsh'), agentsHome = join(root, 'agents'), dataDir = join(root, 'state'), workspace = join(root, 'project')
  directories.push(root)
  mkdirSync(join(dshHome, 'skills'), { recursive: true }); mkdirSync(join(agentsHome, 'skills'), { recursive: true }); mkdirSync(workspace, { recursive: true })
  const service = new SkillsService(dataDir, { dshHome, agentsHome, ...(extra.custom ? { customSkillDirs: extra.custom } : {}) }, extra.gateway)
  return { root, dshHome, agentsHome, dataDir, workspace, service }
}
function writeSkill(root: string, key: string, description = 'Fixture skill', body = 'Body\n', extra = '') {
  const dir = join(root, key); mkdirSync(dir, { recursive: true })
  const text = `---\nname: ${key}\ndescription: "${description}"\n${extra}---\n\n# ${key}\n\n${body}`
  writeFileSync(join(dir, 'SKILL.md'), text)
  return { dir, file: join(dir, 'SKILL.md'), text }
}
const directories: string[] = []
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const pack = (files: Package[]): string => Buffer.concat(files.map(f => f.data)).toString('base64')

/** Minimal stored + deflated ZIP writer for traversal and limit tests. */
function zip(entries: Array<{ name: string; data: Buffer | string; method?: number; link?: boolean }>): Buffer {
  const locals: Buffer[] = []; const centrals: Buffer[] = []; let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8'); const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    const method = entry.method ?? 8
    const compressed = method === 8 ? deflateRawSync(raw) : raw
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(method, 8)
    local.writeUInt32LE(0, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(method, 10)
    central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28)
    const mode = entry.link ? ((0o120777) << 16) >>> 0 : ((0o100644) << 16) >>> 0; central.writeUInt32LE(mode, 38); central.writeUInt32LE(offset, 42)
    locals.push(local, name, compressed); centrals.push(central, name); offset += local.length + name.length + compressed.length
  }
  const dir = Buffer.concat(centrals); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

describe('skill path, frontmatter and package safety', () => {
  it('accepts only relative paths inside the skill and refuses traversal, drive letters and dependency folders', () => {
    expect(safeArchivePath('scripts/run.py')).toBe('scripts/run.py')
    expect(safeArchivePath('.\\scripts\\run.py')).toBe('scripts/run.py')
    for (const bad of ['../escape', 'a/../../b', '/etc/passwd', 'C:\\Windows\\x', 'c:/x', 'a//b', '', './../x']) expect(safeArchivePath(bad), bad).toBeUndefined()
    expect(editableResourcePath('references/guide.md')).toBe('references/guide.md')
    expect(editableResourcePath('SKILL.md')).toBeUndefined()
    for (const bad of ['node_modules/x.js', 'scripts/__pycache__/x.pyc', 'venv/lib/x', '.venv/x', '.git/config', '.dsh-tingfeng-skill-state/x', 'sub/node_modules/y']) expect(editableResourcePath(bad), bad).toBeUndefined()
  })

  it('quotes a description containing a colon or hash so YAML does not truncate, keeping the rest of the file intact', () => {
    const raw = '---\nname: demo\ndescription: Use this: carefully # not a comment\n---\n\n# Body\n'
    const repaired = repairSkillFrontmatter(raw)
    expect(repaired).toContain('description: "Use this: carefully # not a comment"')
    expect(repaired.endsWith('---\n\n# Body\n')).toBe(true)
    expect(validateContent(repaired, 'demo').text).toBe(repaired)
    const fine = '---\nname: demo\ndescription: "Already quoted"\n---\n'
    expect(repairSkillFrontmatter(fine)).toBe(fine)
  })

  it('enforces the 64 KiB SKILL.md write limit with an actionable message and rejects invalid frontmatter', () => {
    expect(() => validateContent('---\nname: demo\ndescription: ' + 'x'.repeat(70 * 1024) + '\n---\n')).toThrow(/64 KiB/)
    expect(() => validateContent('---\nname: Bad Name\ndescription: x\n---\n')).toThrow(/invalid skill name|frontmatter/)
    expect(() => validateContent('no frontmatter')).toThrow(/frontmatter/i)
    expect(() => validateContent('---\nname: demo\n---\n')).toThrow(/name and description/)
    expect(() => validateContent('---\nname: demo\ndescription: x\n---\n', 'other')).toThrow(/does not match/)
  })

  it('refuses archive traversal, links, oversized entries and over-limit packages before writing anything', () => {
    const good = zip([{ name: 'SKILL.md', data: '---\nname: demo\ndescription: x\n---\n' }, { name: 'scripts/a.sh', data: 'echo hi' }])
    expect(archiveFiles(good).map(f => f.path).sort()).toEqual(['SKILL.md', 'scripts/a.sh'])
    expect(() => archiveFiles(zip([{ name: '../evil.txt', data: 'x' }]))).toThrow(/unsafe|不安全的路径|outside/i)
    expect(() => archiveFiles(zip([{ name: 'SKILL.md', data: '---\nname: demo\ndescription: x\n---\n' }, { name: 'C:/abs.txt', data: 'x' }]))).toThrow(/unsafe|不安全的路径/i)
    expect(() => archiveFiles(zip([{ name: 'SKILL.md', data: '---\nname: demo\ndescription: x\n---\n' }, { name: 'link', data: '../x', link: true }]))).toThrow(/link|链接/i)
    expect(() => archiveFiles(zip([{ name: 'SKILL.md', data: '---\nname: demo\ndescription: x\n---\n' }, { name: 'big.bin', data: Buffer.alloc(4 * 1024 * 1024 + 1, 1), method: 0 }]))).toThrow(/4 MiB/)
    expect(() => readPackage([{ path: 'SKILL.md', data: Buffer.from('x') }, { path: 'node_modules/a.js', data: Buffer.from('x') }])).toThrow(/依赖|dependency/i)
    const many: Package[] = Array.from({ length: 301 }, (_, i) => ({ path: 'f' + i + '.txt', data: Buffer.from('x') }))
    expect(() => readPackage(many)).toThrow(/300/)
    expect(() => readPackage([{ path: 'SKILL.md', data: Buffer.from('x') }, { path: 'Notes.txt', data: Buffer.from('a') }, { path: 'notes.txt', data: Buffer.from('b') }])).toThrow(/重复/)
    expect(() => checkSkillBundle([{ path: 'SKILL.md', data: Buffer.from('---\nname: demo\ndescription: x\n---\n') }, { path: 'big.bin', data: Buffer.alloc(4 * 1024 * 1024 + 1) }], 'demo')).toThrow(/4 MiB/)
    expect(checkSkillBundle(archiveFiles(good), 'demo').length).toBe(2)
  })

  it('keeps the featured catalog usable: every entry parses to a GitHub repository', () => {
    const items = officialCatalog()
    expect(items.length).toBeGreaterThan(10)
    for (const item of items) {
      expect(item.repository).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+$/)
      expect(item.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
    expect(parseRepositorySpec('owner/repo')).toEqual({ repository: 'https://github.com/owner/repo' })
    expect(parseRepositorySpec('https://github.com/owner/repo/tree/dev/skills/demo')).toEqual({ repository: 'https://github.com/owner/repo', ref: 'dev', path: 'skills/demo' })
    expect(parseRepositorySpec('owner/repo/skills/demo')).toEqual({ repository: 'https://github.com/owner/repo', path: 'skills/demo' })
    expect(() => parseRepositorySpec('just-a-word')).toThrow(/owner\/repo/)
  })
})

describe('skill library: discovery', () => {
  it('lists project and user roots in DSH load order, flags shadows, links and skipped problems', async () => {
    const f = fixture()
    const project = join(f.workspace, 'nested', 'dir'); mkdirSync(project, { recursive: true }); mkdirSync(join(f.workspace, '.git'))
    const projectDsh = join(f.workspace, '.dsh', 'skills'); mkdirSync(projectDsh, { recursive: true })
    writeSkill(projectDsh, 'shared', 'project version')
    writeSkill(join(f.dshHome, 'skills'), 'shared', 'user version')
    writeSkill(join(f.dshHome, 'skills'), 'alpha', 'user alpha')
    writeSkill(join(f.agentsHome, 'skills'), 'agents-only')
    mkdirSync(join(f.dshHome, 'skills', '.system'), { recursive: true })
    writeFileSync(join(f.dshHome, 'skills', '.system', 'internal.md'), 'x')
    const broken = join(f.dshHome, 'skills', 'broken'); mkdirSync(broken); writeFileSync(join(broken, 'SKILL.md'), '---\nname: Broken\ndescription: x\n---\n')
    const external = join(f.root, 'linked-target', 'SKILL.md'); mkdirSync(join(f.root, 'linked-target')); writeFileSync(external, '---\nname: linked\ndescription: Linked\n---\n')
    symlinkSync(join(f.root, 'linked-target'), join(f.dshHome, 'skills', 'linked'), 'junction')
    const catalog = f.service.catalog(project)
    const roots = f.service.roots(project)
    expect(roots.map(r => r.kind)).toEqual(['project-dsh', 'project-agents', 'user-dsh', 'user-agents'])
    expect(roots[0]!.path).toBe(projectDsh)
    const shared = catalog.skills.filter(s => s.name === 'shared')
    expect(shared.find(s => s.root === 'project-dsh')!.shadowedBy).toBeUndefined()
    expect(shared.find(s => s.root === 'user-dsh')!.shadowedBy).toBe('project-dsh:shared')
    const linked = catalog.skills.find(s => s.key === 'linked')!
    expect(linked.linked).toBe(true); expect(linked.blocked).toMatch(/link/i)
    expect(catalog.skills.some(s => s.key === 'broken')).toBe(false)
    expect(catalog.skills.some(s => s.key === 'internal')).toBe(false)
    expect(catalog.problems.some(p => p.key === 'broken')).toBe(true)
    // Without a workspace only user roots are listed.
    expect(f.service.catalog().roots.map(r => r.kind)).toEqual(['user-dsh', 'user-agents'])
    // customSkillDirs appear read-only between project and user roots.
    const customDir = join(f.root, 'custom-skills'); const g = fixture({ custom: [customDir] })
    writeSkill(customDir, 'custom-one')
    const listed = g.service.catalog(); const customRoot = listed.roots.find(r => r.kind === 'custom')!
    expect(customRoot.readonly).toBe(true); expect(customRoot.skills.map(s => s.key)).toEqual(['custom-one'])
  })

  it('reads one resource file and refuses missing or unsafe paths', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha')
    writeFileSync(join(skill.dir, 'notes.md'), 'hello notes')
    const detail = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    expect(detail.files.map(x => x.path)).toEqual(['notes.md'])
    expect((await f.service.file({ root: 'user-dsh', key: 'alpha' }, 'notes.md')).content).toBe('hello notes')
    await expect(f.service.file({ root: 'user-dsh', key: 'alpha' }, '../secret')).rejects.toThrow(/Unsafe|不安全的路径/)
    await expect(f.service.file({ root: 'user-dsh', key: 'alpha' }, 'missing.md')).rejects.toThrow(/not found/)
  })
})

describe('skill library: editing, history and rollback', () => {
  it('repairs and saves SKILL.md, stores a version and rolls back to the original', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha', 'Original')
    const before = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    const saved = await f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: before.hash, content: '---\nname: alpha\ndescription: Use this: now\n---\n\nNew body\n', confirm: true })
    expect(readFileSync(skill.file, 'utf8')).toContain('description: "Use this: now"')
    expect(saved.content).toContain('New body')
    expect(saved.versions).toHaveLength(1)
    expect(saved.versions[0].content).toContain('Original')
    await expect(f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: before.hash, content: saved.content, confirm: true })).rejects.toThrow(/changed/)
    await expect(f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: before.hash, content: 'x'.repeat(70 * 1024), confirm: true })).rejects.toThrow(/changed|64 KiB/)
    const current = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    await expect(f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: current.hash, content: '---\nname: alpha\ndescription: ' + 'x'.repeat(70 * 1024) + '\n---\n', confirm: true })).rejects.toThrow(/64 KiB/)
    expect(readFileSync(skill.file, 'utf8')).toBe(saved.content)
    const restored = await f.service.rollback({ root: 'user-dsh', key: 'alpha', expectedHash: saved.hash, versionId: saved.versions[0].id, confirm: true })
    expect(readFileSync(skill.file, 'utf8')).toBe(skill.text)
    expect(restored.versions.length).toBe(2)
    expect(restored.versions[0].reason).toBe('before rollback')
  })

  it('creates a new skill only with explicit confirmation and rejects name mismatches', async () => {
    const f = fixture()
    await expect(f.service.save({ root: 'user-dsh', key: 'fresh', expectedHash: '', content: '---\nname: fresh\ndescription: New\n---\n' })).rejects.toThrow(/Confirm creating/)
    await expect(f.service.save({ root: 'user-dsh', key: 'fresh', expectedHash: '', content: '---\nname: other\ndescription: New\n---\n', confirm: true })).rejects.toThrow(/does not match/)
    const created = await f.service.save({ root: 'user-dsh', key: 'fresh', expectedHash: '', content: '---\nname: fresh\ndescription: New\n---\n', confirm: true })
    expect(created.name).toBe('fresh'); expect(existsSync(join(f.dshHome, 'skills', 'fresh', 'SKILL.md'))).toBe(true)
    await expect(f.service.save({ root: 'user-dsh', key: 'fresh', expectedHash: '', content: '---\nname: fresh\ndescription: New\n---\n', confirm: true })).rejects.toThrow(/already exists/)
  })

  it('saves changed resource files in the version snapshot and restores them on rollback', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha')
    writeFileSync(join(skill.dir, 'script.sh'), 'echo old')
    const before = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    const saved = await f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: before.hash, confirm: true, files: { 'script.sh': Buffer.from('echo new').toString('base64') } })
    expect(readFileSync(join(skill.dir, 'script.sh'), 'utf8')).toBe('echo new')
    expect(saved.versions[0].files).toEqual(['script.sh'])
    await f.service.rollback({ root: 'user-dsh', key: 'alpha', expectedHash: saved.hash, versionId: saved.versions[0].id, confirm: true })
    expect(readFileSync(join(skill.dir, 'script.sh'), 'utf8')).toBe('echo old')
    await expect(f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: (await f.service.detail({ root: 'user-dsh', key: 'alpha' })).hash, confirm: true, files: { '../escape.sh': Buffer.from('x').toString('base64') } })).rejects.toThrow(/Unsafe|不安全的路径/)
    await expect(f.service.save({ root: 'user-dsh', key: 'alpha', expectedHash: (await f.service.detail({ root: 'user-dsh', key: 'alpha' })).hash, confirm: true, files: { 'node_modules/x.js': Buffer.from([1]).toString('base64') } })).rejects.toThrow(/Invalid editable path/)
  })

  it('narrows backups to the changed paths for a bundle over the full-backup limit and restores only those paths', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'huge')
    // 17 MiB of supporting files in chunks that each stay under 4 MiB: the full bundle exceeds 16 MiB.
    for (let i = 0; i < 5; i++) writeFileSync(join(skill.dir, 'blob' + i + '.bin'), Buffer.alloc(3.5 * 1024 * 1024, i + 1))
    writeFileSync(join(skill.dir, 'extra.txt'), 'extra old')
    mkdirSync(join(skill.dir, 'node_modules', 'dep'), { recursive: true }); writeFileSync(join(skill.dir, 'node_modules', 'dep', 'huge.js'), 'not backed up')
    const before = await f.service.detail({ root: 'user-dsh', key: 'huge' })
    expect(before.files.map(x => x.path)).not.toContain('node_modules/dep/huge.js')
    const saved = await f.service.save({ root: 'user-dsh', key: 'huge', expectedHash: before.hash, confirm: true, files: {
      'extra.txt': Buffer.from([0, 1, 2, 3]).toString('base64'),
      'added.txt': Buffer.from('new file').toString('base64'),
    } })
    expect([...readFileSync(join(skill.dir, 'extra.txt'))]).toEqual([0, 1, 2, 3])
    expect(saved.versions).toHaveLength(1)
    expect(saved.versions[0].scoped).toEqual(['added.txt', 'extra.txt'])
    expect(saved.versions[0].absent).toEqual(['added.txt'])
    expect(existsSync(join(f.dataDir, 'backups', dirHash(f, 'huge'), saved.versions[0].id, 'files', 'blob0.bin'))).toBe(false)
    // A full-bundle snapshot is refused before writing, naming the limit.
    await expect(f.service.switchInvocation({ root: 'user-dsh', key: 'huge', expectedHash: saved.hash, modelInvocable: false, userInvocable: true, confirm: true })).rejects.toThrow(/16 MiB|1024/)
    // Rollback puts back the scoped paths, including removing the file that did not exist before.
    const restored = await f.service.rollback({ root: 'user-dsh', key: 'huge', expectedHash: saved.hash, versionId: saved.versions[0].id, confirm: true })
    expect(readFileSync(join(skill.dir, 'extra.txt'), 'utf8')).toBe('extra old')
    expect(existsSync(join(skill.dir, 'added.txt'))).toBe(false)
    for (let i = 0; i < 5; i++) expect(statSync(join(skill.dir, 'blob' + i + '.bin')).size).toBe(3.5 * 1024 * 1024)
    expect(readFileSync(join(skill.dir, 'node_modules', 'dep', 'huge.js'), 'utf8')).toBe('not backed up')
    expect(restored.versions).toHaveLength(2)
  })

  it('refuses a scoped change whose own backup is over the limit before writing', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'big')
    const changed: Record<string, string> = {}
    for (let i = 0; i < 5; i++) {
      writeFileSync(join(skill.dir, 'old' + i + '.bin'), Buffer.alloc(3.5 * 1024 * 1024, 1))
      changed['old' + i + '.bin'] = Buffer.alloc(3.5 * 1024 * 1024, 2).toString('base64')
    }
    const detail = await f.service.detail({ root: 'user-dsh', key: 'big' })
    // The whole bundle exceeds 16 MiB (so the snapshot narrows to the changes) and the changed files alone exceed it too: refuse before writing.
    await expect(f.service.save({ root: 'user-dsh', key: 'big', expectedHash: detail.hash, confirm: true, files: changed })).rejects.toThrow(/16 MiB|1024|超过/)
    for (let i = 0; i < 5; i++) expect(readFileSync(join(skill.dir, 'old' + i + '.bin'))[0]).toBe(1)
    expect(existsSync(join(f.dataDir, 'backups'))).toBe(false)
  })
})

function dirHash(f: ReturnType<typeof fixture>, key: string): string {
  return (f.service as any).versionRoot({ root: 'user-dsh', key }).split(/[\\/]/).pop()
}

describe('skill library: invocation switches', () => {
  it('toggles only the two native frontmatter lines and restores original bytes when returned to the original state', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha', 'Alpha', 'Instructions.\n', 'user-invocable: true # keep me\n')
    const original = readFileSync(skill.file, 'utf8')
    const row = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    expect(row.invocation).toEqual({ modelInvocable: true, userInvocable: true })
    const off = await f.service.switchInvocation({ root: 'user-dsh', key: 'alpha', expectedHash: row.hash, modelInvocable: false, userInvocable: true, confirm: true })
    const after = readFileSync(skill.file, 'utf8')
    expect(after).toContain('disable-model-invocation: true')
    expect(after).toContain('user-invocable: true # keep me')
    expect(after.replace('disable-model-invocation: true\n', '')).toBe(original)
    expect(off.invocation).toEqual({ modelInvocable: false, userInvocable: true })
    const userOff = await f.service.switchInvocation({ root: 'user-dsh', key: 'alpha', expectedHash: off.hash, modelInvocable: false, userInvocable: false, confirm: true })
    expect(readFileSync(skill.file, 'utf8')).toContain('user-invocable: false # keep me')
    expect(userOff.invocation).toEqual({ modelInvocable: false, userInvocable: false })
    const restored = await f.service.switchInvocation({ root: 'user-dsh', key: 'alpha', expectedHash: userOff.hash, modelInvocable: true, userInvocable: true, confirm: true })
    expect(readFileSync(skill.file, 'utf8')).toBe(original)
    expect(restored.invocation).toEqual({ modelInvocable: true, userInvocable: true })
    expect(restored.versions.length).toBe(3)
  })

  it('lets memory-curator be disabled like any skill, and remembers the original switch lines across later edits', async () => {
    const f = fixture(); const curator = writeSkill(join(f.dshHome, 'skills'), 'memory-curator')
    const row = await f.service.detail({ root: 'user-dsh', key: 'memory-curator' })
    const off = await f.service.switchInvocation({ root: 'user-dsh', key: 'memory-curator', expectedHash: row.hash, modelInvocable: false, userInvocable: false, confirm: true })
    expect(off.invocation).toEqual({ modelInvocable: false, userInvocable: false })
    const edited = await f.service.save({ root: 'user-dsh', key: 'memory-curator', expectedHash: off.hash, content: off.content.replace('Body\n', 'Body edited\n'), confirm: true })
    const back = await f.service.switchInvocation({ root: 'user-dsh', key: 'memory-curator', expectedHash: edited.hash, modelInvocable: true, userInvocable: true, confirm: true })
    // DSH reads "disable-model-invocation: false" as model-invocable again; the edit became the new baseline.
    expect(back.invocation).toEqual({ modelInvocable: true, userInvocable: true })
    expect(readFileSync(curator.file, 'utf8')).toContain('Body edited')
  })

  it('keeps linked skills read-only unless the linked target is explicitly allowed, writing through the link', async () => {
    const f = fixture(); const external = join(f.root, 'external'); mkdirSync(external)
    writeFileSync(join(external, 'SKILL.md'), '---\nname: linked\ndescription: Linked\n---\n')
    const link = join(f.dshHome, 'skills', 'linked'); symlinkSync(external, link, 'junction')
    const target = { root: 'user-dsh', key: 'linked' }
    const row = await f.service.detail(target)
    expect(row.linked).toBe(true); expect(row.rootWritable).toBe(true)
    await expect(f.service.save({ ...target, expectedHash: row.hash, content: row.content + '\n', confirm: true })).rejects.toThrow(/link/i)
    await expect(f.service.switchInvocation({ ...target, expectedHash: row.hash, modelInvocable: false, userInvocable: true, confirm: true })).rejects.toThrow(/link/i)
    expect(readFileSync(join(external, 'SKILL.md'), 'utf8')).not.toContain('disable-model-invocation')
    const saved = await f.service.save({ ...target, expectedHash: row.hash, content: row.content + '\nMore\n', confirm: true, allowLinks: true })
    expect(saved.content).toContain('More')
    expect(readFileSync(join(external, 'SKILL.md'), 'utf8')).toContain('More')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(realpathSync(link)).toBe(realpathSync(external))
  })
})

describe('skill library: rename, trash and history keepsake', () => {
  it('previews rename impact without touching disk, then renames the folder and frontmatter name together', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha')
    writeFileSync(join(skill.dir, 'ref.md'), 'reference')
    const row = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    const plan: any = await f.service.rename({ root: 'user-dsh', key: 'alpha', nextName: 'beta', expectedHash: row.hash })
    expect(plan.from).toBe('alpha'); expect(plan.to).toBe('beta')
    expect(plan.changes.map((c: any) => c.kind)).toEqual(['move-directory', 'update-frontmatter', 'update-path'])
    expect(existsSync(skill.dir)).toBe(true); expect(existsSync(join(f.dshHome, 'skills', 'beta'))).toBe(false)
    const renamed: any = await f.service.rename({ root: 'user-dsh', key: 'alpha', nextName: 'beta', expectedHash: row.hash, confirm: true })
    expect(renamed.name).toBe('beta')
    expect(existsSync(skill.dir)).toBe(false)
    expect(readFileSync(join(f.dshHome, 'skills', 'beta', 'SKILL.md'), 'utf8')).toContain('name: beta')
    expect(readFileSync(join(f.dshHome, 'skills', 'beta', 'ref.md'), 'utf8')).toBe('reference')
    await expect(f.service.rename({ root: 'user-dsh', key: 'beta', nextName: 'Bad Name', expectedHash: renamed.hash })).rejects.toThrow(/lowercase|hyphens/)
    await expect(f.service.detail({ root: 'user-dsh', key: 'alpha' })).rejects.toThrow(/not found/)
  })

  it('moves skills into the Trash, restores them (with bundled files), previews conflicts and purges permanently', async () => {
    const f = fixture(); const skill = writeSkill(join(f.dshHome, 'skills'), 'alpha'); writeFileSync(join(skill.dir, 'extra.txt'), 'keep me')
    const row = await f.service.detail({ root: 'user-dsh', key: 'alpha' })
    await expect(f.service.remove({ root: 'user-dsh', key: 'alpha', expectedHash: row.hash })).rejects.toThrow(/Confirm/)
    const moved = await f.service.remove({ root: 'user-dsh', key: 'alpha', expectedHash: row.hash, confirm: true })
    expect(existsSync(skill.dir)).toBe(false)
    const trash = await f.service.trash()
    expect(trash).toHaveLength(1); expect(trash[0].bytes).toBeGreaterThan(0)
    const preview = await f.service.restorePreview({ id: moved.id })
    expect(preview).toMatchObject({ key: 'alpha', conflict: false })
    mkdirSync(join(f.dshHome, 'skills', 'alpha')); writeFileSync(join(f.dshHome, 'skills', 'alpha', 'SKILL.md'), 'x')
    expect((await f.service.restorePreview({ id: moved.id })).conflict).toBe(true)
    await expect(f.service.restoreTrash({ id: moved.id, confirm: true })).rejects.toThrow(/already exists/)
    // Restore under a new name when the old name is taken.
    const under = await f.service.restoreTrash({ id: moved.id, name: 'alpha-restored', confirm: true })
    expect(under.moved).toBe(true)
    expect(readFileSync(join(f.dshHome, 'skills', 'alpha-restored', 'SKILL.md'), 'utf8')).toContain('name: alpha-restored')
    expect(readFileSync(join(f.dshHome, 'skills', 'alpha-restored', 'extra.txt'), 'utf8')).toBe('keep me')
    expect(await f.service.trash()).toHaveLength(0)
    // A second removal purges for good.
    const againRow = await f.service.detail({ root: 'user-dsh', key: 'alpha-restored' })
    const moved2 = await f.service.remove({ root: 'user-dsh', key: 'alpha-restored', expectedHash: againRow.hash, confirm: true })
    await expect(f.service.purgeTrash({ id: moved2.id })).rejects.toThrow(/Confirm permanent/)
    await expect(f.service.restoreTrash({ id: moved2.id, name: 'alpha-restored', confirm: true })).resolves.toMatchObject({ moved: true })
    const row3 = await f.service.detail({ root: 'user-dsh', key: 'alpha-restored' })
    const moved3 = await f.service.remove({ root: 'user-dsh', key: 'alpha-restored', expectedHash: row3.hash, confirm: true })
    expect(await f.service.purgeTrash({ id: moved3.id, confirm: true })).toEqual({ purged: moved3.id })
    expect(existsSync(join(f.dataDir, 'trash', moved3.id))).toBe(false)
    // History snapshots of the edits were kept (separate from Trash).
    expect(existsSync(join(f.dataDir, 'backups'))).toBe(true)
  })
})

describe('skill library: safe market, preview and isolated staging', () => {
  const remoteSkill = '---\nname: remote-demo\ndescription: Remote demo\n---\n\n# Remote demo\n\nFollow the bundled guide.\n'
  const remoteFiles: Record<string, string> = {
    'SKILL.md': remoteSkill,
    'scripts/run.sh': '#!/bin/sh\necho run\n',
    'references/guide.md': '# Guide\n',
    'assets/logo.bin': '\0binary',
  }
  function fakeGateway(log: { urls: string[] } = { urls: [] }): Gateway {
    return async (url) => {
      log.urls.push(url)
      const ok = (data: string | Buffer) => { const buffer = Buffer.from(data); return { ok: true, status: 200, text: async () => buffer.toString('utf8'), arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer } }
      if (url.startsWith('https://api.github.com/repos/owner/demo/git/trees/main')) {
        return ok(JSON.stringify({ tree: [
          { path: 'skills/demo/SKILL.md', type: 'blob' }, { path: 'skills/demo/scripts/run.sh', type: 'blob' },
          { path: 'skills/demo/references/guide.md', type: 'blob' }, { path: 'skills/demo/assets/logo.bin', type: 'blob' }, { path: 'other/README.md', type: 'blob' },
        ] }))
      }
      const m = /raw\.githubusercontent\.com\/owner\/demo\/main\/skills\/demo\/(.+)$/u.exec(url)
      if (m) { const content = remoteFiles[decodeURIComponent(m[1]!)]; if (content !== undefined) return ok(content) }
      return { ok: false, status: 404, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }
    }
  }

  it('previews full remote SKILL.md text and file contents in memory only, without touching any skill root', async () => {
    const log = { urls: [] as string[] }
    const f = fixture({ gateway: fakeGateway(log) })
    const p = await f.service.preview({ repo: 'owner/demo', path: 'skills/demo' })
    expect(p.name).toBe('remote-demo')
    expect(p.content).toBe(remoteSkill)
    expect(p.repository).toBe('https://github.com/owner/demo')
    expect(p.notice).toBe('第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。')
    const files = Object.fromEntries(p.files.map((x: any) => [x.path, x]))
    expect(files['SKILL.md'].text).toBe(remoteSkill)
    expect(files['scripts/run.sh'].text).toContain('echo run')
    expect(files['references/guide.md'].text).toContain('# Guide')
    expect(files['assets/logo.bin'].binary).toBe(true)
    expect(log.urls.every(u => u.startsWith('https://api.github.com/') || u.startsWith('https://raw.githubusercontent.com/'))).toBe(true)
    // Nothing was written under any skill or staging directory.
    expect(readdirSync(join(f.dshHome, 'skills'))).toEqual([])
    expect(existsSync(join(f.dataDir, 'staged'))).toBe(false)
    // A cached preview does not refetch.
    const calls = log.urls.length; await f.service.preview({ repo: 'https://github.com/owner/demo', path: 'skills/demo' })
    expect(log.urls.length).toBe(calls)
  })

  it('stages only under the plugin data directory, outside every DSH scan root, and installs only after confirmation', async () => {
    const f = fixture({ gateway: fakeGateway() })
    const staged = await f.service.stagePackage({ repo: 'owner/demo', path: 'skills/demo', confirm: true })
    expect(staged.id).toMatch(/^stage-/)
    const stageDir = join(f.dataDir, 'staged', staged.id)
    expect(existsSync(join(stageDir, 'skill', 'SKILL.md'))).toBe(true)
    // The staging directory is not inside any root DSH scans.
    const scanRoots = [join(f.dshHome, 'skills'), join(f.agentsHome, 'skills'), join(f.workspace, '.dsh', 'skills'), join(f.workspace, '.agents', 'skills')]
    expect(scanRoots.some(root => resolve(stageDir).startsWith(resolve(root) + '\\') || resolve(stageDir).startsWith(resolve(root) + '/'))).toBe(false)
    // DSH's catalog cannot see the staged skill before confirmation.
    expect(f.service.catalog(f.workspace).skills.some(s => s.name === 'remote-demo')).toBe(false)
    expect(existsSync(join(f.dshHome, 'skills', 'remote-demo'))).toBe(false)
    expect(await f.service.staged()).toHaveLength(1)
    expect((await f.service.stagedFile({ id: staged.id }, 'scripts/run.sh')).content).toContain('echo run')
    await expect(f.service.installStaged({ id: staged.id })).rejects.toThrow(/Confirm/)
    // Unconfirmed install does nothing.
    expect(existsSync(join(f.dshHome, 'skills', 'remote-demo'))).toBe(false)
    const installed = await f.service.installStaged({ id: staged.id, confirm: true })
    expect(installed.name).toBe('remote-demo')
    expect(readFileSync(join(f.dshHome, 'skills', 'remote-demo', 'SKILL.md'), 'utf8')).toBe(remoteSkill)
    for (const path of ['scripts/run.sh', 'references/guide.md', 'assets/logo.bin']) expect(existsSync(join(f.dshHome, 'skills', 'remote-demo', path))).toBe(true)
    expect(installed.installed.files).toBe(4)
    expect(await f.service.staged()).toHaveLength(0)
    expect(f.service.catalog().skills.some(s => s.name === 'remote-demo' && s.root === 'user-dsh')).toBe(true)
  })

  it('requires overwrite confirmation for an existing same-name skill and backs the old one up to history and Trash first', async () => {
    const f = fixture({ gateway: fakeGateway() })
    const existing = writeSkill(join(f.dshHome, 'skills'), 'remote-demo', 'Local original')
    const oldHash = (await f.service.detail({ root: 'user-dsh', key: 'remote-demo' })).hash
    const staged = await f.service.stagePackage({ repo: 'owner/demo', path: 'skills/demo', confirm: true })
    expect(staged.existing).toMatchObject({ root: 'user-dsh', key: 'remote-demo' })
    await expect(f.service.installStaged({ id: staged.id, confirm: true })).rejects.toThrow(/overwrite|覆盖|already exists/)
    expect(readFileSync(existing.file, 'utf8')).toContain('Local original')
    const installed = await f.service.installStaged({ id: staged.id, confirm: true, overwrite: true })
    expect(installed.installed.replacedTrashId).toBeTruthy()
    expect(readFileSync(existing.file, 'utf8')).toBe(remoteSkill)
    const trash = await f.service.trash()
    expect(trash.some(t => t.id === installed.installed.replacedTrashId && t.name === 'remote-demo')).toBe(true)
    expect(await f.service.staged()).toHaveLength(0)
    void oldHash
  })

  it('discards a staged package on request without installing it', async () => {
    const f = fixture({ gateway: fakeGateway() })
    const staged = await f.service.stagePackage({ repo: 'owner/demo', path: 'skills/demo', confirm: true })
    expect(await f.service.discardStaged({ id: staged.id })).toEqual({ discarded: staged.id })
    expect(await f.service.staged()).toHaveLength(0)
    expect(existsSync(join(f.dataDir, 'staged', staged.id))).toBe(false)
    expect(existsSync(join(f.dshHome, 'skills', 'remote-demo'))).toBe(false)
  })

  it('previews and stages a local archive (base64) and a local directory through the same safety checks and text preview', async () => {
    const f = fixture()
    const archive = zip([
      { name: 'demo/SKILL.md', data: remoteSkill }, { name: 'demo/scripts/run.sh', data: 'echo run' }, { name: 'demo/notes.txt', data: 'notes' },
    ])
    const p = await f.service.preview({ archive: pack([{ path: 'pkg.zip', data: archive }]) })
    expect(p.name).toBe('remote-demo')
    expect(p.files.find((x: any) => x.path === 'scripts/run.sh').text).toContain('echo run')
    expect(p.files.find((x: any) => x.path === 'notes.txt').text).toBe('notes')
    const staged = await f.service.stagePackage({ archive: pack([{ path: 'pkg.zip', data: archive }]), confirm: true })
    await f.service.installStaged({ id: staged.id, confirm: true })
    expect(readFileSync(join(f.dshHome, 'skills', 'remote-demo', 'notes.txt'), 'utf8')).toBe('notes')

    const local = join(f.root, 'local-skill'); mkdirSync(join(local, 'scripts'), { recursive: true })
    writeFileSync(join(local, 'SKILL.md'), remoteSkill); writeFileSync(join(local, 'scripts', 'run.sh'), 'echo local')
    mkdirSync(join(local, 'node_modules', 'dep'), { recursive: true }); writeFileSync(join(local, 'node_modules', 'dep', 'junk.js'), 'junk')
    const lp = await f.service.preview({ localPath: local })
    expect(lp.name).toBe('remote-demo'); expect(lp.files.map((x: any) => x.path).sort()).toEqual(['SKILL.md', 'scripts/run.sh'])
    await expect(f.service.preview({ archive: pack([{ path: 'pkg.zip', data: zip([{ name: '../evil', data: 'x' }]) }]) })).rejects.toThrow(/unsafe|不安全的路径/)
  })

  it('refuses a repository whose SKILL.md is malformed and reports the reason instead of staging broken packages', async () => {
    const badGateway = async (url: string) => {
      const data = url.includes('/git/trees/') ? JSON.stringify({ tree: [{ path: 'node_modules/x.js', type: 'blob' }, { path: 'SKILL.md', type: 'blob' }] }) : '---\nname: bad\ndescription x\n---\n'
      const buffer = Buffer.from(data)
      return { ok: true, status: 200, text: async () => data, arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer }
    }
    const f = fixture({ gateway: badGateway })
    await expect(f.service.stagePackage({ repo: 'owner/bad', confirm: true })).rejects.toThrow(/依赖|dependency|cache/i)
    const malformed = async (url: string) => {
      const data = url.includes('/git/trees/') ? JSON.stringify({ tree: [{ path: 'SKILL.md', type: 'blob' }] }) : '---\nname: bad\ndescription x\n---\n'
      const buffer = Buffer.from(data)
      return { ok: true, status: 200, text: async () => data, arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer }
    }
    const g = fixture({ gateway: malformed })
    await expect(g.service.stagePackage({ repo: 'owner/bad2', confirm: true })).rejects.toThrow(/frontmatter|YAML/i)
  })
})


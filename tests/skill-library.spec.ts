import { lstatSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SkillsService } from '../plugins/dsh-tingfeng-source-skills/src/library.ts'

const directories: string[] = []
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }) })
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'tf-skill-library-')); directories.push(root)
  const dshHome = join(root, 'dsh'), agentsHome = join(root, 'agents'), dataDir = join(root, 'state')
  mkdirSync(join(dshHome, 'skills'), { recursive: true }); mkdirSync(agentsHome, { recursive: true })
  return { dshHome, agentsHome, dataDir, service: new SkillsService(dataDir, { dshHome, agentsHome }) }
}
const original = '---\r\nname: alpha\r\ndescription: "Fixture" # keep\r\n# comment\r\n---\r\n\r\n# Body\r\nUse the literal 1.5 in this example.\r\n'
const target = { root: 'user-dsh', key: 'alpha' }
async function make(s: SkillsService) {
  mkdirSync(join(join(s.homeDsh, 'skills'), 'alpha'), { recursive: true })
  const file = join(s['roots']()[0]!.path, 'alpha', 'SKILL.md'); writeFileSync(file, original)
  return { file, row: await s.detail(target) }
}

describe('local skills library', () => {
  it('keeps the frontmatter switches reversible byte-for-byte and respects optimistic edits', async () => {
    const { service, dataDir } = fixture(); const { file, row } = await make(service)
    expect(readFileSync(file, 'utf8')).toBe(original)
    console.log('CHANGE',JSON.stringify(row.content),JSON.stringify(original),row.hash, JSON.stringify(row.invocation))
    const changed = await service.switchInvocation({ ...target, expectedHash: row.hash, modelInvocable: false, userInvocable: true, confirm: true })
        expect(readFileSync(file, 'utf8')).toBe(original.replace('\r\n---\r\n', '\r\ndisable-model-invocation: true\r\n---\r\n'))
    await expect(service.switchInvocation({ ...target, expectedHash: row.hash, modelInvocable: true, userInvocable: true, confirm: true })).rejects.toThrow(/changed/)
    const restored = await service.switchInvocation({ ...target, expectedHash: changed.hash, modelInvocable: true, userInvocable: true, confirm: true })
    expect(readFileSync(file, 'utf8')).toBe(original)
    expect(statSync(dataDir).isDirectory()).toBe(true)
    expect(restored.versions).toHaveLength(2)
  })
  it('restores an explicit old boolean value, preserves body and EOL, and rejects linked edits', async () => {
    const { service, dshHome, dataDir } = fixture(); const { file, row } = await make(service)
    const explicit = '---\nname: alpha\ndescription: Sample\ndisable-model-invocation: false # intentional\nuser-invocable: true\n---\n'
    writeFileSync(file, explicit); const detail = await service.detail(target)
    const off = await service.switchInvocation({ ...target, expectedHash: detail.hash, modelInvocable: false, userInvocable: false, confirm: true })
    // 关闭模型调用 = 标准字段 disable-model-invocation: true；只改这一行的值，行内注释与其它字节不动。
    expect(readFileSync(file, 'utf8')).toContain('disable-model-invocation: true # intentional')
    expect(readFileSync(file, 'utf8')).toContain('user-invocable: false')
    const back = await service.switchInvocation({ ...target, expectedHash: off.hash, modelInvocable: true, userInvocable: true, confirm: true })
    expect(readFileSync(file, 'utf8')).toBe(explicit)
    const original = join(dataDir, 'origin'); mkdirSync(original, { recursive: true }); const shared = join(original, 'SKILL.md'); writeFileSync(shared, explicit)
    const linked = join(dshHome, 'skills', 'alpha'); rmSync(linked, { recursive: true }); symlinkSync(original, linked, 'junction')
    console.log('roots', service.roots(), service.homeDsh, join(dshHome,'skills','alpha'))
    const linkRow = await service.detail(target); expect(linkRow.linked).toBe(true)
    await expect(service.switchInvocation({ ...target, expectedHash: linkRow.hash, modelInvocable: false, userInvocable: true, confirm: true })).rejects.toThrow(/link/i)
    expect(readFileSync(shared, 'utf8')).toBe(explicit)
    expect(lstatSync(linked).isSymbolicLink()).toBe(true)
  })
  it('saves a new skill, records history, moves to trash and restores it', async () => {
    const { service, dshHome } = fixture()
    const created = await service.save({ ...target, expectedHash: '', content: original, confirm: true });  expect(created).toMatchObject({ name: 'alpha' })
    const saved = await service.save({ ...target, expectedHash: (await service.detail(target)).hash, content: original.replace('literal 1.5', 'literal 2.0'), confirm: true })
    expect(saved.versions).toHaveLength(1)
    const restored = await service.rollback({ ...target, expectedHash: saved.hash, versionId: saved.versions[0].id, confirm: true })
    expect(restored.content).toBe(original)
    const moved = await service.remove({ ...target, expectedHash: restored.hash, confirm: true })
    expect(moved).toMatchObject({ key: 'alpha' }); expect((await service.trash()).length).toBe(1)
    expect(() => statSync(join(dshHome, 'skills', 'alpha'))).toThrow()
    const unboxed = await service.restoreTrash({ id: moved.id, confirm: true }); expect(unboxed.key).toBe('alpha')
    expect((await service.detail(target)).name).toBe('alpha')
  })
})

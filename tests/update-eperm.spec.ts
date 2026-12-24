import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProcessRunner } from '../src/host/process.ts'
import { VersionUpdateManager, windowsUpdateLockError } from '../src/host/version-updates.ts'

const roots: string[] = []
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function fixture(current: string, latest: string) {
  const profile = mkdtempSync(join(tmpdir(), 'tf-eperm-')); roots.push(profile)
  const packageRoot = join(profile, 'node_modules', 'dsh-tingfeng')
  mkdirSync(packageRoot, { recursive: true })
  writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-web', dependencies: { 'dsh-tingfeng': current } }))
  writeFileSync(join(profile, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: 'dsh-tingfeng', version: current }))
  writeFileSync(join(packageRoot, 'keep.js'), 'keep these bytes')
  const run = vi.fn<ProcessRunner>()
  const manager = new VersionUpdateManager({
    packageManifestPath: join(packageRoot, 'package.json'), dshHome: profile,
    mnemonCliPath: () => '/missing/mnemon',
    resolveExecutable: (name: string) => name === 'pnpm' ? '/fake/pnpm' : undefined,
    processRunner: run, fetchNpmLatest: async () => latest, fetchMnemonLatest: async () => undefined,
  })
  return { profile, packageRoot, run, manager, latest, current }
}

describe('Windows update ERR_PNPM_EPERM recovery (B7)', () => {
  it('recognizes file-lock error codes from pnpm output', () => {
    expect(windowsUpdateLockError('[ERR_PNPM_EPERM] EPERM: operation not permitted, rename')).toBe(true)
    expect(windowsUpdateLockError('ERR_PNPM_EBUSY busy')).toBe(true)
    expect(windowsUpdateLockError('EPERM')).toBe(true)
    expect(windowsUpdateLockError('ERR_PNPM_NO_OFFLINE_TARBALL')).toBe(false)
    expect(windowsUpdateLockError('404 Not Found')).toBe(false)
  })

  it('retries a locked install once after pnpm left an empty package shell and completes when the retry succeeds', async () => {
    const f = fixture('0.5.2', '0.5.3')
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    let calls = 0
    f.run.mockImplementation(async (_command, args) => {
      calls += 1
      expect(args).toEqual(['add', 'dsh-tingfeng@0.5.3', '--save-exact'])
      if (calls === 1) { for (const name of readdirSync(f.packageRoot)) rmSync(join(f.packageRoot, name), { force: true }); return { stdout: '', stderr: '[ERR_PNPM_EPERM] EPERM: operation not permitted, rename', exitCode: 1 } }
      mkdirSync(f.packageRoot, { recursive: true })
      writeFileSync(join(f.packageRoot, 'package.json'), JSON.stringify({ name: 'dsh-tingfeng', version: f.latest }))
      writeFileSync(join(f.profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-web', dependencies: { 'dsh-tingfeng': f.latest } }))
      return { stdout: 'updated', stderr: '', exitCode: 0 }
    })
    const result = await f.manager.update('dsh-tingfeng')
    expect(result).toMatchObject({ updated: true, previousVersion: '0.5.2', currentVersion: '0.5.3', restartRequired: true })
    expect(f.run).toHaveBeenCalledTimes(2)
    // The temporary backup is cleaned up after a successful update.
    const backupRoot = join(f.profile, 'update-backups')
    expect(!existsSync(backupRoot) || readdirSync(backupRoot).length === 0).toBe(true)
  })

  it('restores the previous package and profile metadata when the retry also fails, and reports backup and repair command', async () => {
    const f = fixture('0.5.2', '0.5.3')
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    f.run.mockImplementation(async () => {
      for (const name of existsSync(f.packageRoot) ? readdirSync(f.packageRoot) : []) rmSync(join(f.packageRoot, name), { recursive: true, force: true })
      writeFileSync(join(f.profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-web', dependencies: { 'dsh-tingfeng': '0.5.3' } }))
      return { stdout: '', stderr: '[ERR_PNPM_EPERM] EPERM: operation not permitted, rename', exitCode: 1 }
    })
    let error: any
    try { await f.manager.update('dsh-tingfeng') } catch (caught) { error = caught }
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toContain('ERR_PNPM_EPERM')
    expect(error.message).toContain('Restored dsh-tingfeng@0.5.2')
    expect(error.message).toMatch(/Backup of the previous package: .+package/u)
    expect(error.message).toContain('pnpm add dsh-tingfeng@0.5.3 --save-exact')
    expect(f.run).toHaveBeenCalledTimes(2)
    // Old package bytes and profile metadata are back.
    expect(readFileSync(join(f.packageRoot, 'keep.js'), 'utf8')).toBe('keep these bytes')
    expect(JSON.parse(readFileSync(join(f.packageRoot, 'package.json'), 'utf8')).version).toBe('0.5.2')
    expect(JSON.parse(readFileSync(join(f.profile, 'package.json'), 'utf8')).dependencies['dsh-tingfeng']).toBe('0.5.2')
    // The backup location stays available for manual repair.
    const backupRoot = join(f.profile, 'update-backups')
    const entries = readdirSync(backupRoot)
    expect(entries.length).toBe(1)
    expect(existsSync(join(backupRoot, entries[0]!, 'package', 'keep.js'))).toBe(true)
    expect(error.backupPath).toBe(join(backupRoot, entries[0]!))
  })

  it('does not retry or touch a non-empty package directory on a non-lock failure', async () => {
    const f = fixture('0.5.2', '0.5.3')
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    f.run.mockResolvedValue({ stdout: '', stderr: 'ERR_PNPM_NO_OFFLINE_TARBALL offline', exitCode: 1 })
    await expect(f.manager.update('dsh-tingfeng')).rejects.toThrow(/ERR_PNPM_NO_OFFLINE_TARBALL/)
    expect(f.run).toHaveBeenCalledTimes(1)
    expect(readFileSync(join(f.packageRoot, 'keep.js'), 'utf8')).toBe('keep these bytes')
  })

  it('keeps the non-Windows path free of backup directories and single-attempt', async () => {
    const f = fixture('0.5.2', '0.5.3')
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    f.run.mockResolvedValue({ stdout: '', stderr: 'EPERM', exitCode: 1 })
    await expect(f.manager.update('dsh-tingfeng')).rejects.toThrow(/EPERM/)
    expect(f.run).toHaveBeenCalledTimes(1)
    expect(existsSync(join(f.profile, 'update-backups'))).toBe(false)
  })
})

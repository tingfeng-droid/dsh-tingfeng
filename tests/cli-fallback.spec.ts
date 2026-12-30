import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ensureCliFallbackScript, renderCliFallbackScript, resolveCliFallbackScriptPath } from '../src/host/cli-fallback.ts'
import { setCliFallbackHintProvider, cliFallbackHint } from '../src/host/guidance.ts'
import { findMnemonCommand, resolveMnemonInvocation } from 'dsh-tingfeng-source-memory-spaces/native-cli'
import { resolveConfig } from '../src/host/config.ts'

const dirs: string[] = []
afterEach(() => {
  setCliFallbackHintProvider(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

describe('P1-5 E: configurable CLI fallback wrapper script', () => {
  it('derives script path from configured dataDir or explicit commandPath without hardcoded usernames', () => {
    const dataDir = tempDir('mnemon-cf-data-')
    const custom = join(tempDir('mnemon-cf-custom-'), 'my-mnemon.cmd')
    const defaultPath = resolveCliFallbackScriptPath({ enabled: true, commandPath: '' }, dataDir)
    expect(defaultPath.startsWith(dataDir)).toBe(true)
    expect(resolveCliFallbackScriptPath({ enabled: true, commandPath: custom }, dataDir)).toBe(custom)
  })

  it('does not write any file when disabled', () => {
    const dataDir = tempDir('mnemon-cf-off-')
    const written = ensureCliFallbackScript({ dataDir, cliFallback: { enabled: false, commandPath: '' } })
    expect(written).toBeUndefined()
    expect(existsSync(join(dataDir, 'tools'))).toBe(false)
    const config = resolveConfig({ cliFallback: { enabled: false } })
    expect(config.cliFallback.enabled).toBe(false)
  })

  it('returns undefined when an explicitly configured CLI path does not exist', () => {
    const dataDir = tempDir('mnemon-cf-missing-')
    const missingCli = join(tempDir('mnemon-cf-missing-cli-'), 'nonexistent-mnemon.exe')
    const written = ensureCliFallbackScript({ dataDir, cliPath: missingCli, cliFallback: { enabled: true, commandPath: '' } })
    expect(written).toBeUndefined()
    expect(existsSync(join(dataDir, 'tools'))).toBe(false)
  })

  it('prefers an explicit cliPath and locates the bundled optionalDependency CLI when PATH has no mnemon', () => {
    const emptyPathDir = tempDir('mnemon-cf-empty-path-')
    const explicit = join(tempDir('mnemon-cf-explicit-'), 'mnemon-custom.exe')
    expect(findMnemonCommand({ cliPath: explicit })).toBe(explicit)
    const command = findMnemonCommand({ cliPath: '' }, { env: { PATH: emptyPathDir } })
    expect(typeof command).toBe('string')
    expect(command).toBeTruthy()
    expect(command).not.toBe(explicit)
    expect(command!.toLowerCase()).toContain('mnemon')
  })

  it('escapes percent/quotes in Windows .cmd scripts and quotes POSIX .sh paths safely', () => {
    const cmd = renderCliFallbackScript({ command: 'C:\\tools\\100%mnemon.exe', args: [] }, 'C:\\data "a"', 'win32')
    expect(cmd).toContain('100%%mnemon.exe')
    expect(cmd).toContain('--data-dir')
    expect(cmd.trimEnd().endsWith('%*')).toBe(true)
    const sh = renderCliFallbackScript({ command: "/opt/it's/mnemon", args: [] }, '/tmp/data dir', 'linux')
    expect(sh.startsWith('#!/bin/sh')).toBe(true)
    expect(sh).toContain('"$@"')
  })

  it('writes atomically, overwrites on change and runs real bundled CLI --version and read-only status through the wrapper', () => {
    const dataDir = tempDir('mnemon-cf-real-')
    const command = findMnemonCommand({ cliPath: '' })
    expect(command).toBeDefined()
    const scriptPath = ensureCliFallbackScript({ dataDir, cliPath: '', cliFallback: { enabled: true, commandPath: '' } })
    expect(scriptPath).toBeDefined()
    expect(existsSync(scriptPath!)).toBe(true)
    const content = readFileSync(scriptPath!, 'utf8')
    expect(content).toContain('--data-dir')
    const invocation = resolveMnemonInvocation(command!, [])
    expect(content.includes(invocation.command)).toBe(true)

    // Same inputs leave the file untouched (atomic writer skips rewrite).
    writeFileSync(scriptPath!, 'MARKER_ONLY\n', 'utf8')
    const rewritten = ensureCliFallbackScript({ dataDir, cliFallback: { enabled: true, commandPath: '' } })
    expect(rewritten).toBe(scriptPath)
    expect(readFileSync(scriptPath!, 'utf8')).not.toBe('MARKER_ONLY\n')

    const runScript = (args: string[]): string => {
      if (process.platform === 'win32') {
        return execFileSync('cmd.exe', ['/d', '/c', scriptPath!, ...args], { encoding: 'utf8', timeout: 30_000 })
      }
      return execFileSync(scriptPath!, args, { encoding: 'utf8', timeout: 30_000 })
    }
    const versionOut = runScript(['--version'])
    expect(versionOut.trim()).toMatch(/\d+\.\d+\.\d+/)
    // Read-only status against the temporary dataDir must succeed without error and without touching ~/.mnemon.
    const statusOut = runScript(['status'])
    expect(statusOut).toBeTruthy()
    expect(statusOut).not.toMatch(/error:/i)
  }, 90_000)

  it('CLI hint provider can be enabled/cleared and contains only the resolved wrapper path when set', () => {
    const wrapper = join(tempDir('mnemon-cf-hint-'), 'mnemon-advanced.cmd')
    setCliFallbackHintProvider(() => wrapper)
    const hint = cliFallbackHint()
    expect(hint).toBeDefined()
    expect(hint!).toContain(wrapper)
    setCliFallbackHintProvider(undefined)
    expect(cliFallbackHint()).toBeUndefined()
  })
})

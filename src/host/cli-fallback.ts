import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, win32 } from 'node:path'
import { findMnemonCommand, resolveMnemonInvocation } from 'dsh-tingfeng-source-memory-spaces/native-cli'
import type { CommandDiscoveryOptions } from 'dsh-tingfeng-source-memory-spaces/native-cli'

export interface CliFallbackConfig {
  enabled: boolean
  commandPath: string
}

/** Resolve the script path without hardcoding any drive letter or username. */
export function resolveCliFallbackScriptPath(config: CliFallbackConfig, dataDir: string, homeDir?: string): string {
  if (config.commandPath.trim() !== '') return config.commandPath.trim()
  const root = dataDir.trim() !== '' ? dataDir : join(homeDir ?? homedir(), '.dsh')
  const name = process.platform === 'win32' ? 'mnemon-advanced.cmd' : 'mnemon-advanced.sh'
  return join(root, 'tools', 'mnemon-fallback', name)
}

function cmdQuote(value: string): string {
  return `"${value.replace(/"/g, '""').replace(/%/g, '%%')}"`
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function renderCliFallbackScript(
  invocation: { command: string; args: string[]; env?: NodeJS.ProcessEnv },
  dataDir: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') {
    const lines = ['@echo off']
    if (invocation.env?.ELECTRON_RUN_AS_NODE === '1') lines.push('set "ELECTRON_RUN_AS_NODE=1"')
    const prefix = [invocation.command, ...invocation.args, '--data-dir', dataDir].map(cmdQuote).join(' ')
    lines.push(`${prefix} %*`)
    return lines.join('\r\n') + '\r\n'
  }
  const lines = ['#!/bin/sh']
  if (invocation.env?.ELECTRON_RUN_AS_NODE === '1') lines.push('export ELECTRON_RUN_AS_NODE=1')
  const prefix = [invocation.command, ...invocation.args, '--data-dir', dataDir].map(shQuote).join(' ')
  lines.push(`exec ${prefix} "$@"`)
  return lines.join('\n') + '\n'
}

/**
 * Atomically write (or update when CLI/dataDir changed) the advanced-management
 * wrapper script. Returns its path, or undefined when disabled or no CLI exists.
 */
export function ensureCliFallbackScript(
  config: { cliPath?: string; dataDir: string; cliFallback: CliFallbackConfig },
  options: CommandDiscoveryOptions & { platform?: NodeJS.Platform } = {},
): string | undefined {
  if (!config.cliFallback.enabled) return undefined
  const platform = options.platform ?? process.platform
  const command = findMnemonCommand({ ...(config.cliPath === undefined ? {} : { cliPath: config.cliPath }) }, { ...options, platform })
  if (command === undefined || !existsSync(command)) return undefined
  const targetPath = resolveCliFallbackScriptPath(config.cliFallback, config.dataDir, options.home)
  const isCmd = platform === 'win32' || win32.extname(targetPath).toLowerCase() === '.cmd'
  const invocation = resolveMnemonInvocation(command, [])
  const content = renderCliFallbackScript(invocation, config.dataDir, isCmd ? 'win32' : 'linux')
  try {
    if (readFileSync(targetPath, 'utf8') === content) return targetPath
  } catch { /* missing or unreadable: write fresh below */ }
  mkdirSync(dirname(targetPath), { recursive: true })
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tempPath, content, 'utf8')
    renameSync(tempPath, targetPath)
    if (!isCmd) chmodSync(targetPath, 0o755)
  } finally {
    try { rmSync(tempPath, { force: true }) } catch { /* already renamed */ }
  }
  return targetPath
}

#!/usr/bin/env node
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { SkillsService } from './library.ts'

export { SkillsService } from './library.ts'
export type { Target, SkillResource, LoadedSkill } from './library.ts'
export {
  ROOTS, WRITABLE_ROOTS, IGNORED_DIRECTORIES, PRIVATE_STATE_DIRECTORY, MAX_SKILL_BYTES, MAX_RESOURCE_BYTES, MAX_BUNDLE_BYTES, MAX_BUNDLE_FILES, PACKAGE_LIMITS,
  archiveFiles, checkSkillBundle, editableResourcePath, previewText, readPackage, safeArchivePath, validateContent,
  withRepairedFrontmatter, repairSkillFrontmatter, setFrontmatterKey, withInvocation, withPreservedSwitchBytes, parseSkill, hash,
  type Package, type Root, type SkillRow,
} from './data.ts'
export { withPreservedSwitchBytes as withCompatibleSwitches } from './data.ts'

export const name = 'dsh-tingfeng-source-skills'
export const provide = ['dshTingfengSkills']

export interface Config {
  dshHome?: string
  agentsHome?: string
  /** Extra read-only roots that DSH's filesystem skill provider also scans (from that component's own config). */
  customSkillDirs?: string[]
  dataDir?: string
}

/**
 * Descriptor for the Starter's Tools group. It declares the `tools` role only:
 * no Source, Strategy or enhancement, so the Model View compiler ignores it.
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
 * Mount the local skill library as a Cordis service. A Tools component:
 * it registers no Source, contributes no prompt and never reaches a Model View.
 * The Host looks the service up on demand for its management RPC.
 */
export function apply(ctx: import('@deepseek-ai/cordis').Context, config: Config = {}): void {
  const profile = ctx.get('profileContext' as never) as { dir?: string } | undefined
  const fallbackRoot = resolve(config.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'))
  const dataDir = config.dataDir ?? (typeof profile?.dir === 'string' && profile.dir !== '' ? join(profile.dir, 'dsh-tingfeng-skills') : join(fallbackRoot, 'dsh-tingfeng-skills'))
  const service = new SkillsService(dataDir, {
    ...(config.dshHome === undefined ? {} : { dshHome: config.dshHome }),
    ...(config.agentsHome === undefined ? {} : { agentsHome: config.agentsHome }),
    ...(config.customSkillDirs === undefined ? {} : { customSkillDirs: config.customSkillDirs }),
  })
  ctx.provide('dshTingfengSkills', service)
}

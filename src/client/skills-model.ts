export type SkillTab = 'library' | 'market' | 'trash'
export type SkillEditTab = 'skill' | 'files' | 'history'
export const SKILL_TABS: ReadonlyArray<{ id: SkillTab; zh: string; en: string }> = [
  { id: 'library', zh: '本机技能', en: 'Installed skills' },
  { id: 'market', zh: '技能市场', en: 'Skill market' },
  { id: 'trash', zh: '回收站', en: 'Trash' },
]
export type SkillRootKind = 'project-dsh' | 'project-agents' | 'custom' | 'user-dsh' | 'user-agents'
export const SKILL_ROOT_LABEL: Record<SkillRootKind, { zh: string; en: string }> = {
  'project-dsh': { zh: '项目 · .dsh/skills', en: 'Project · .dsh/skills' },
  'project-agents': { zh: '项目 · .agents/skills', en: 'Project · .agents/skills' },
  custom: { zh: '自定义目录（只读）', en: 'Custom directory (read-only)' },
  'user-dsh': { zh: '个人 · ~/.dsh/skills', en: 'Personal · ~/.dsh/skills' },
  'user-agents': { zh: '共享 · ~/.agents/skills', en: 'Shared · ~/.agents/skills' },
}
export const SKILL_STORAGE_PREFIX = 'dsh-tingfeng.skills.ui.v1.'
export const SKILL_THIRD_PARTY_NOTICE = '第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。'
export const SKILL_SWITCH_HINT = '若停用写入门禁依赖的技能（如 memory-curator），写记忆门禁会因无法读取它而继续拦截写入。'
/** Persisted UI preferences (collapse state, switch warning dismissal) live in localStorage, per browser. */
export function loadSkillUiState<T>(read: (key: string) => string | null, key: string, fallback: T): T {
  try {
    const raw = read(SKILL_STORAGE_PREFIX + key)
    if (raw === null) return fallback
    const parsed = JSON.parse(raw) as T
    return parsed === null || parsed === undefined ? fallback : parsed
  } catch { return fallback }
}
export function saveSkillUiState(write: (key: string, value: string) => void, key: string, value: unknown): void {
  try { write(SKILL_STORAGE_PREFIX + key, JSON.stringify(value)) } catch { /* storage unavailable or full */ }
}

export interface SkillRowLike {
  key: string; name: string; description: string; root: string; rootPath?: string; path?: string
  hash: string; content?: string; bytes: number; modifiedAt?: string
  invocation?: { modelInvocable: boolean; userInvocable: boolean }
  resources?: number; blocked?: string; linked?: boolean; linkTarget?: string; readOnly?: boolean; large?: boolean
  whenToUse?: string; shadowedBy?: string; workspace?: string
}
export interface SkillRootLike { kind: string; path: string; exists?: boolean; writable?: boolean; readonly?: boolean; workspace?: string; skills?: SkillRowLike[] }

/** Matches a skill by name, description, path or folder. Case-insensitive, trimmed. */
export function filterSkills<T extends SkillRowLike>(skills: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return [...skills]
  return skills.filter(s => `${s.name} ${s.description ?? ''} ${s.key} ${s.path ?? ''} ${s.rootPath ?? ''}`.toLowerCase().includes(needle))
}

/**
 * Groups skills by root in DSH load order. A search match keeps its group open even
 * when the fold was collapsed earlier; without a search the remembered fold applies.
 * Roots with no skills are omitted unless they have a filter hit (never).
 */
export function groupSkillsForView<T extends SkillRowLike>(
  skills: readonly T[],
  roots: readonly SkillRootLike[],
  query: string,
  collapsed: Readonly<Record<string, boolean>>,
): Array<{ root: SkillRootLike; skills: T[]; collapsed: boolean; hits: number }> {
  const matched = filterSkills(skills, query)
  const searching = query.trim() !== ''
  const byKind = new Map<string, T[]>()
  for (const s of matched) { const list = byKind.get(s.root) ?? []; list.push(s); byKind.set(s.root, list) }
  const order: SkillRootLike[] = [...roots]
  for (const s of matched) if (!order.some(r => r.kind === s.root)) order.push({ kind: s.root, path: s.rootPath ?? '' })
  const seen = new Set<string>()
  const groups: Array<{ root: SkillRootLike; skills: T[]; collapsed: boolean; hits: number }> = []
  for (const root of order) {
    if (seen.has(root.kind)) continue
    seen.add(root.kind)
    const list = byKind.get(root.kind) ?? []
    if (list.length === 0 && !searching) {
      // Keep empty existing roots visible so the user can see where skills would be written.
      if (root.exists) groups.push({ root, skills: [], collapsed: Boolean(collapsed[root.kind]), hits: 0 })
      continue
    }
    if (list.length === 0 && searching) continue
    groups.push({ root, skills: list, collapsed: searching ? false : Boolean(collapsed[root.kind]), hits: list.length })
  }
  return groups
}
export function toggleCollapsed(collapsed: Readonly<Record<string, boolean>>, kind: string): Record<string, boolean> {
  const next = { ...collapsed }
  if (next[kind]) delete next[kind]; else next[kind] = true
  return next
}

/** Never allow model invocation and user "/" use to be switched together without an explicit confirmation. */
export function nextInvocation(current: { modelInvocable: boolean; userInvocable: boolean } | undefined, field: 'modelInvocable' | 'userInvocable'): { modelInvocable: boolean; userInvocable: boolean } {
  const base = current ?? { modelInvocable: true, userInvocable: true }
  return { ...base, [field]: !base[field] }
}

/** Compare a fresh overview with the one already on screen; return true when the visible data changed. */
export function skillOverviewSignature(overview: any): string {
  if (overview === null || overview === undefined) return ''
  const skills = Array.isArray(overview.skills) ? overview.skills.map((s: any) => `${s.root}:${s.key}:${s.hash}`) : []
  const trash = Array.isArray(overview.trash) ? overview.trash.map((t: any) => `${t.id}:${t.bytes ?? ''}`) : []
  const problems = Array.isArray(overview.problems) ? overview.problems.map((p: any) => `${p.root}:${p.key}:${p.reason}`) : []
  return JSON.stringify({ skills, trash, problems })
}

/** What an install from the staged list is allowed to do right now. */
export function installBlockedReason(input: { writable: boolean; busy: boolean; staged: any | undefined; overwrite: boolean; targetExists: boolean }): string | undefined {
  if (!input.writable) return '当前为只读，无法安装'
  if (input.busy) return '正在处理上一个操作'
  if (input.staged === undefined) return '还没有暂存区的技能包'
  if (input.targetExists && !input.overwrite) return '目标目录已有同名技能；勾选“同名覆盖（旧技能先进入回收站）”后才能安装'
  return undefined
}

/** A short, safe one-line source label for a staged package. */
export function stagedSourceLabel(staged: any): string {
  const source = typeof staged?.source === 'string' ? staged.source : ''
  const at = staged?.at ? String(staged.at).slice(0, 16).replace('T', ' ') : ''
  return `${source || '未知来源'}${at ? ' · ' + at : ''}`
}

/** Encode text as base64 in the browser without corrupting non-Latin characters. */
export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

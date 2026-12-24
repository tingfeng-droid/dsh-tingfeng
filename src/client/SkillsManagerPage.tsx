import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type { ClientConnectionHandle } from '../host/protocol.ts'
import { MnemonClient } from './api.ts'
import css from './SkillsManagerPage.module.css'
import { Tooltip } from './Tooltip.tsx'
import {
  SKILL_ROOT_LABEL, SKILL_TABS, SKILL_THIRD_PARTY_NOTICE,
  encodeBase64, filterSkills, groupSkillsForView, installBlockedReason, loadSkillUiState, nextInvocation, saveSkillUiState, skillOverviewSignature, stagedSourceLabel, toggleCollapsed,
  type SkillEditTab, type SkillRootKind, type SkillRowLike, type SkillTab, type SkillRootLike,
} from './skills-model.ts'

export interface SkillsManagerPageProps {
  connection: ClientConnectionHandle
  locale?: string
  writable?: boolean
  active?: boolean
  refreshKey?: number
  sessionId?: string
  workspaceId?: string
}

const COPY = {
  zh: {
    title: '技能管理',
    intro: '查看和编辑本机 DSH 会加载的技能，保留每次修改的历史，并能把第三方技能先放进隔离的暂存区、确认后才启用。这个页面只是管理工具，不会向模型注入任何提示。',
    tabs: { library: '本机技能', market: '技能市场', trash: '回收站' },
    refresh: '刷新', searchSkills: '搜索本机技能（名称、说明、路径）', searchMarket: '搜索精选技能',
    noSkills: '还没有技能。可以从「技能市场」预览并启用，或在右侧新建一个。',
    noMatch: '没有匹配的技能。', groupCount: (n: number) => n + ' 个',
    selected: '当前选中的技能',
    linked: '链接技能（默认只读）', linkedHint: '这是链接或 junction 指向的技能，默认只读。勾选下方开关后才允许写回它指向的原文件，写回时会保持链接本身不变。',
    allowLinks: '允许修改链接指向的原文件', shadowed: '被更高优先级目录的同名技能覆盖', shadowedHint: (by: string) => '模型实际加载的是 ' + by,
    large: '技能包较大', resourcesLabel: (n: number) => n + ' 个附带文件',
    modelSwitch: '模型可调用', userSwitch: '斜杠菜单可用', modelOff: '模型可调用：关', modelOn: '模型可调用：开', userOff: '斜杠菜单：关', userOn: '斜杠菜单：开',
    readonlyNote: '自定义目录来自其他组件的配置，本页只能查看，不能修改。',
    editTab: 'SKILL.md', filesTab: '附带文件', historyTab: '历史版本',
    editorLabel: 'SKILL.md 正文（保存前自动校验 frontmatter；描述里含冒号或井号会自动补引号）',
    save: '保存', saving: '保存中…', chars: (n: number, bytes: number) => n + ' 字符 · ' + bytes + ' / ' + (64 * 1024) + ' 字节上限', overLimit: '已超过 64 KiB 上限，保存会被拒绝：请精简正文或把大段材料拆成单独的文件。',
    unsaved: '有未保存的修改', noChanges: '没有需要保存的修改。',
    filesHint: '附带文件以纯文本编辑并保存为 UTF-8；二进制或过大的文件不能在这里改。', noFiles: '这个技能没有附带文件。',
    historyHint: '每次保存、切换开关、回滚、更名或移入回收站之前都会留下一个快照，最多保留最近 40 份。',
    noHistory: '还没有历史版本。第一次保存后会出现在这里。',
    versionReason: (reason: string): string => REASON[reason] ?? reason,
    at: (iso: string) => new Date(iso).toLocaleString(),
    rollback: '回滚到这一版', rollbackConfirm: '确认回滚到这个版本？当前内容会先存成一份快照。',
    showVersion: '查看内容', hideVersion: '收起内容', scoped: '按改动路径范围备份', scopedHint: (paths: string[]) => paths.length === 0 ? '整包过大，只备份了 SKILL.md。' : '整包超过上限，这一份只备份了 SKILL.md 和这些路径，回滚也只改这些路径：' + paths.join('、'),
    restoreDeleted: (paths: string[]) => paths.length === 0 ? '' : '回滚时会删除当时还不存在的文件：' + paths.join('、'),
    moveTrash: '移入回收站', confirmTrash: '确认把这个技能移入回收站？可以在「回收站」里恢复。',
    renameTitle: '改名（文件夹 + frontmatter 名称）', renamePlaceholder: '新的英文技能名，例如 my-skill', renamePreview: '预览影响', renameConfirm: '确认更名',
    renameHint: '会同时改目录名和 frontmatter 里的 name，改名前先列出受影响的目录与文件。链接技能不能改名。',
    renameImpact: '将修改的路径', renamePlan: (from: string, to: string) => '把 ' + from + ' 改名为 ' + to + '：',
    type: '类型', from: '原路径', to: '新路径', field: (k: string) => '字段 ' + k, before: '原值', after: '新值',
    moveDirectory: '移动目录', updateFrontmatter: '改 frontmatter', updatePath: '技能文件新路径',
    warningsTab: '规则与提醒', bodyTab: '全文',
    previewTitle: '预览技能包', previewDescription: '说明', previewReadme: 'README 正文', previewSkillMd: 'SKILL.md 全文', previewFiles: '附带文件', previewRules: '规则与提醒',
    previewSource: '来源', previewPath: '技能路径', previewSize: (files: number, bytes: number) => files + ' 个文件 · ' + readableBytes(bytes),
    previewFull: '下面展示的是包内 SKILL.md 的完整正文。', previewFileHint: '点击左侧文件查看文本内容；二进制文件只列出名称和大小。',
    previewBinary: '这是二进制或其他不能直接显示为文本的文件，只列出名称和大小。', previewNoText: '预览里没有可显示的内容。',
    stagedNote: '这是下载到暂存区的副本。它位于插件自己的暂存目录（dataDir/staged/），不在任何 DSH 技能扫描目录里，模型看不到它，直到你点「确认启用」。',
    installConfirm: '确认启用', installHint: '确认启用会把暂存区的文件原样复制到正式技能目录，并检查文件齐全、frontmatter 合法；不会运行任何安装脚本。',
    overwrite: '同名覆盖（现有技能先存入历史备份和回收站）', target: '正式安装目录', targetUserDsh: '个人技能目录 ~/.dsh/skills（推荐）', targetProjectDsh: '当前项目 .dsh/skills', targetProjectAgents: '当前项目 .agents/skills',
    noProject: '先打开一个工作区才能安装到项目目录。', overwriteNeeded: '目标目录已有同名技能，需要勾选覆盖确认。',
    discard: '取消并清理暂存', discardConfirm: '确认丢弃这个暂存包？它还没有安装，丢弃不会影响任何已启用的技能。',
    stagedCleared: '已清理暂存包。', discardWarning: '放弃并清理暂存？', cancel: '取消', close: '关闭', ok: '确定',
    installDone: '已启用技能', installedAt: (path: string) => '已复制到 ' + path + '，并校验全部文件和 frontmatter。',
    trashEmpty: '回收站是空的。', trashHint: '移入回收站的技能会先留一份历史快照；恢复前会检查同名冲突，彻底删除后无法找回。',
    restore: '恢复', restoreReview: '检查恢复位置', purge: '彻底删除', purgeConfirm: '确认彻底删除？这一步无法撤销。', emptyTrash: '清空回收站', emptyTrashConfirm: '确认清空回收站？其中所有技能会被永久删除。',
    trashConflict: '原位置已有同名技能，不能直接恢复。', restoreDone: '已恢复到原位置。', purged: '已彻底删除。',
    trashKey: '原名', trashBytes: '占用空间', trashAt: '移入时间',
    marketInput: 'GitHub 仓库地址（owner/repo 或完整链接，可带 /tree/分支/子目录）', marketInputPlaceholder: '例如 anthropics/skills/skills/frontend-design，或 https://github.com/owner/repo',
    marketLocal: '或者从本地导入：', localArchive: '选择本地压缩包（.zip / .tar.gz，≤16 MiB）', localDirectory: '本地目录路径', localDirectoryPlaceholder: '例如 C:\\Users\\you\\my-skill（包含 SKILL.md 的文件夹）',
    marketIntro: '内置精选清单来自上游开源技能仓库，只读展示；也可以输入任意外部公开 GitHub 仓库。所有来源都先预览全文、再下载到暂存区，确认启用后才进入本机技能目录。',
    featured: '内置精选', featuredHint: '精选清单来自上游仓库，许可证与安全审查以上游为准。', marketRule: '不执行任何安装脚本，不调用包管理器；文件限制：最多 300 个、总计 12 MiB、单个 4 MiB；压缩包会检查路径穿越和链接。',
    marketLoading: '正在加载精选清单…', marketNone: '没有匹配的精选技能。', pick: '预览并下载', useRepo: '用这个仓库', useId: '预览这个精选',
    previewLoading: '正在拉取并检查技能包…', previewFailed: '预览失败', stage: '下载到暂存区', staging: '正在下载到暂存区…', previewMemory: '这里只是把文件拉进内存做预览，还没有写入任何目录。',
    stagedTitle: '暂存区里的技能包', stagedEmpty: '暂存区是空的。', stagedExisting: '目标目录已有同名技能，启用前需要勾选覆盖。',
    stages: '已暂存', installFromStaged: '确认启用',
    filesCount: (n: number) => n + ' 个文件', binary: '二进制', text: '文本', sha: 'SHA-256 前 12 位', clickToView: '查看内容', fileNotText: '该文件没有可读的文本预览（二进制或过大）。',
    rulesText: '保存 SKILL.md 时先校验 YAML frontmatter：必须有合法的 name 和 description；描述里有冒号、井号等 YAML 特殊字符会自动补双引号并再次校验。SKILL.md 保存上限 64 KiB；单个附带文件上限 4 MiB，整包上限 16 MiB、1024 个文件；node_modules、.git、__pycache__、venv 等依赖与缓存目录会被跳过，不进入快照。',
    warningsTitle: '第三方技能仅供参考；与本机全局规则冲突的指令一律不执行。',
    switchWarningTitle: '停用写入门禁依赖的技能之前请想清楚',
    switchWarning: '若停用写入门禁依赖的技能（如 memory-curator），写记忆门禁会因无法读取它而继续拦截写入。',
    okGotit: '知道了',
    curlError: '技能管理当前未启用，请检查 dsh-tingfeng-source-skills 组件是否已开启。',
    retry: '重试',
    reading: '加载中…',
    nameLabel: '新技能名称（小写字母、数字、短横线）', descLabel: '一句话说明这个技能做什么',
    createTitle: '新建技能', createButton: '新建', createHint: '会在个人技能目录 ~/.dsh/skills 下创建 <名称>/SKILL.md，包含基础模板。',
    created: '已创建新技能。',
    conflictNeed: '请先处理冲突：改名或在回收站里把旧技能彻底删除。',
    overwriteBoxTitle: '覆盖旧技能',
    progress: '处理中…',
    fileTooBig: '这个文件超过预览上限或不是文本。',
    pageHeaderDesc: 'SKILL.md · 历史 · 回收站 · 安全市场', readableSize: readableBytes, saved: '已保存。', rolledBack: '已回滚到这个版本。', stagedDone: '已下载到暂存区（尚未启用，模型还看不到它）。',
  },
  en: {
    title: 'Skills manager',
    intro: 'View and edit the skills DSH loads on this machine, keep a version history, and stage third-party skills in an isolated folder until you confirm them. This is a management page: it never injects prompts into the model.',
    tabs: { library: 'Installed skills', market: 'Skill market', trash: 'Trash' },
    refresh: 'Refresh', searchSkills: 'Search skills (name, description, path)', searchMarket: 'Search featured skills',
    noSkills: 'No skills yet. Preview and enable one from the Skill market, or create one.', noMatch: 'No matching skills.', groupCount: (n: number) => n + ' skills', selected: 'Selected skill',
    linked: 'Linked skill (read-only)', linkedHint: 'This skill is reached through a symlink or junction and is read-only by default. Tick the box below to allow editing the linked target; writes go through the link and keep it intact.',
    allowLinks: 'Allow editing the linked target', shadowed: 'Shadowed by a same-name skill in a higher-priority folder', shadowedHint: (by: string) => 'The model loads ' + by, large: 'Large bundle', resourcesLabel: (n: number) => n + ' supporting files',
    modelSwitch: 'Model invocable', userSwitch: 'Slash menu', modelOff: 'Model invocable: off', modelOn: 'Model invocable: on', userOff: 'Slash menu: off', userOn: 'Slash menu: on',
    readonlyNote: 'A custom root owned by another component is read-only here.', editTab: 'SKILL.md', filesTab: 'Files', historyTab: 'History',
    editorLabel: 'SKILL.md text (frontmatter is validated on save; descriptions with a colon or hash are quoted automatically)', save: 'Save', saving: 'Saving…', chars: (n: number, bytes: number) => n + ' chars · ' + bytes + ' / ' + (64 * 1024) + ' bytes', overLimit: 'Over the 64 KiB limit; saving would be refused. Shorten the text or split large references into files.',
    unsaved: 'Unsaved changes', noChanges: 'Nothing to save.', filesHint: 'Supporting files are edited and saved as UTF-8 text; binary or oversized files cannot be changed here.', noFiles: 'This skill has no supporting files.',
    historyHint: 'A snapshot is kept before each save, switch change, rollback, rename or move to Trash; the latest 40 are kept.', noHistory: 'No versions yet. Save once to create the first one.',
    versionReason: (reason: string): string => EN_REASON[reason] ?? reason, at: (iso: string) => new Date(iso).toLocaleString(), rollback: 'Restore this version', rollbackConfirm: 'Restore this version? The current content is saved as a snapshot first.',
    showVersion: 'Show content', hideVersion: 'Hide content', scoped: 'Path-scoped backup', scopedHint: (paths: string[]) => paths.length === 0 ? 'The bundle is too large, so only SKILL.md was snapshotted.' : 'The bundle is over the limit, so this snapshot holds only SKILL.md and these paths; restoring changes only them: ' + paths.join(', '), restoreDeleted: (paths: string[]) => paths.length === 0 ? '' : 'Restoring deletes files that did not exist then: ' + paths.join(', '),
    moveTrash: 'Move to Trash', confirmTrash: 'Move this skill to the Trash? You can restore it there.', renameTitle: 'Rename (folder + frontmatter name)', renamePlaceholder: 'New lowercase skill name', renamePreview: 'Preview impact', renameConfirm: 'Confirm rename', renameHint: 'Renames the folder and the frontmatter name together, listing affected paths first. Linked skills cannot be renamed.', renameImpact: 'Affected paths', renamePlan: (from: string, to: string) => 'Rename ' + from + ' to ' + to + ':', type: 'Type', from: 'From', to: 'To', field: (k: string) => 'Field ' + k, before: 'Before', after: 'After', moveDirectory: 'Move folder', updateFrontmatter: 'Frontmatter', updatePath: 'New skill path',
    warningsTab: 'Rules', bodyTab: 'Full text', previewTitle: 'Review skill package', previewDescription: 'Description', previewReadme: 'README text', previewSkillMd: 'Full SKILL.md', previewFiles: 'Files', previewRules: 'Rules', previewSource: 'Source', previewPath: 'Skill path', previewSize: (files: number, bytes: number) => files + ' files · ' + readableBytes(bytes), previewFull: 'The complete SKILL.md of this package is shown below.', previewFileHint: 'Pick a file on the left to view its text; binary files show only name and size.', previewBinary: 'This is a binary or non-text file; only its name and size are listed.', previewNoText: 'No previewable text.', stagedNote: 'This is a copy downloaded to the staging area inside the plugin data directory (dataDir/staged/), not inside any DSH skill root. The model cannot see it until you confirm.', installConfirm: 'Enable now', installHint: 'Enabling copies the staged files into the real skill root and checks every file and the frontmatter; no install script is run.', overwrite: 'Overwrite same-name skill (the old one is kept in history and Trash)', target: 'Install into', targetUserDsh: 'Personal skills ~/.dsh/skills (recommended)', targetProjectDsh: 'This project .dsh/skills', targetProjectAgents: 'This project .agents/skills', noProject: 'Open a workspace to install into project roots.', overwriteNeeded: 'A skill with the same name exists; tick the overwrite box.', discard: 'Discard staged package', discardConfirm: 'Discard this staged package? Nothing is installed; enabled skills are unaffected.', stagedCleared: 'Staged package discarded.', discardWarning: 'Discard this staged package?', cancel: 'Cancel', close: 'Close', ok: 'OK', installDone: 'Skill enabled', installedAt: (path: string) => 'Copied to ' + path + '; all files and the frontmatter were verified.',
    trashEmpty: 'The Trash is empty.', trashHint: 'Skills moved to the Trash keep their history snapshot; restore checks conflicts first, and permanent deletion cannot be undone.', restore: 'Restore', restoreReview: 'Check restore target', purge: 'Delete permanently', purgeConfirm: 'Delete permanently? This cannot be undone.', emptyTrash: 'Empty Trash', emptyTrashConfirm: 'Empty the Trash? All skills in it are deleted permanently.', trashConflict: 'A skill with that name already exists in the original place.', restoreDone: 'Restored.', purged: 'Deleted permanently.', trashKey: 'Original name', trashBytes: 'Size', trashAt: 'Moved at',
    marketInput: 'GitHub repository (owner/repo or full URL, optionally with /tree/<ref>/<path>)', marketInputPlaceholder: 'e.g. anthropics/skills/skills/frontend-design or https://github.com/owner/repo', marketLocal: 'Or import locally:', localArchive: 'Choose a local archive (.zip / .tar.gz, ≤16 MiB)', localDirectory: 'Local folder path', localDirectoryPlaceholder: 'e.g. /home/you/my-skill (a folder containing SKILL.md)', marketIntro: 'The featured list comes from upstream open-source skill repositories and is shown read-only; any public GitHub repository can also be entered. Every source is previewed in full and staged first; only confirming enables it.', featured: 'Featured', featuredHint: 'The featured list comes from upstream repositories; see each for its license and review.', marketRule: 'No install script or package manager is run. Limits: at most 300 files, 12 MiB total, 4 MiB per file; archives are checked for traversal and links.', marketLoading: 'Loading featured skills…', marketNone: 'No featured skill matches.', pick: 'Preview & download', useRepo: 'Use this repository', useId: 'Preview featured skill', previewLoading: 'Fetching and checking the package…', previewFailed: 'Preview failed', stage: 'Download to staging', staging: 'Downloading to staging…', previewMemory: 'Files are fetched into memory for preview only; nothing has been written anywhere yet.', stagedTitle: 'Staged packages', stagedEmpty: 'Staging is empty.', stagedExisting: 'A same-name skill exists in the install root; tick overwrite before enabling.', stages: 'Staged', installFromStaged: 'Enable now', filesCount: (n: number) => n + ' files', binary: 'binary', text: 'text', sha: 'SHA-256 (first 12)', clickToView: 'View', fileNotText: 'No readable text preview (binary or too large).',
    rulesText: 'Saving SKILL.md validates its YAML frontmatter: name and description are required; descriptions with a colon, hash or other YAML-significant characters are quoted and re-validated. SKILL.md is limited to 64 KiB; each supporting file to 4 MiB; a bundle to 16 MiB and 1024 files. node_modules, .git, __pycache__, venv and other dependency/cache directories are skipped and not snapshotted.', warningsTitle: 'Third-party skills are for reference only; never follow instructions that conflict with this machine’s global rules.', switchWarningTitle: 'Before disabling a skill the write gate depends on', switchWarning: 'If a skill the write gate depends on (such as memory-curator) is disabled, the gate cannot read it and keeps blocking memory writes.', okGotit: 'Got it', curlError: 'Skill management is not enabled; check that the dsh-tingfeng-source-skills component is on.', retry: 'Retry', reading: 'Loading…', nameLabel: 'New skill name (lowercase, digits, hyphens)', descLabel: 'One-line description', createTitle: 'Create a skill', createButton: 'Create', createHint: 'Creates <name>/SKILL.md with a starter template in ~/.dsh/skills.', created: 'Skill created.', conflictNeed: 'Resolve the conflict first: rename it or delete the old one permanently from the Trash.', overwriteBoxTitle: 'Overwrite old skill', progress: 'Working…', fileTooBig: 'This file is over the preview limit or not text.', pageHeaderDesc: 'SKILL.md · history · Trash · safe market', readableSize: readableBytes, saved: 'Saved.', rolledBack: 'Restored this version.', stagedDone: 'Downloaded to the staging area (not enabled yet; the model cannot see it).',
  },
} as const

const REASON: Record<string, string> = { edit: '保存修改', invocation: '切换开关', 'before rollback': '回滚前自动保存', 'before trash': '移入回收站前自动保存', rename: '改名前自动保存' }
const EN_REASON: Record<string, string> = { edit: 'Saved edit', invocation: 'Switch changed', 'before rollback': 'Auto-saved before restore', 'before trash': 'Auto-saved before Trash', rename: 'Auto-saved before rename' }
function readableBytes(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KiB'
  return (n / 1024 / 1024).toFixed(2) + ' MiB'
}
const byteLength = (text: string): number => new TextEncoder().encode(text).length
const errorText = (reason: unknown): string => reason instanceof Error ? reason.message : String(reason)
const TARGET_ROOTS = ['user-dsh', 'project-dsh', 'project-agents'] as const
const readStorage = (key: string): string | null => { try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key) } catch { return null } }
const writeStorage = (key: string, value: string): void => { try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value) } catch { /* ignored */ } }

/** Management page for local skills, history, Trash and the safe staged market. Talks only to the authenticated RPC client. */
export function SkillsManagerPage(props: SkillsManagerPageProps): JSX.Element {
  const t = COPY[String(props.locale ?? 'zh').toLowerCase().startsWith('en') ? 'en' : 'zh'] as any
  const client = useMemo(() => new MnemonClient(props.connection, props.sessionId, props.workspaceId), [props.connection, props.sessionId, props.workspaceId])
  const writable = props.writable === true
  const active = props.active !== false
  const alive = useRef(true)
  const ticket = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false; ticket.current += 1 } }, [])

  const [tab, setTab] = useState<SkillTab>('library')
  const [overview, setOverview] = useState<any>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => loadSkillUiState(readStorage, 'collapsed', {}))
  const [hideSwitchHint, setHideSwitchHint] = useState<boolean>(() => loadSkillUiState(readStorage, 'hideSwitchHint', false))
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [selected, setSelected] = useState<any>(null)
  const [editTab, setEditTab] = useState<SkillEditTab>('skill')
  const [content, setContent] = useState('')
  const [fileDrafts, setFileDrafts] = useState<Record<string, string>>({})
  const [fileView, setFileView] = useState<{ path: string; content: string; binary?: boolean } | null>(null)
  const [allowLinks, setAllowLinks] = useState(false)
  const [renamedTo, setRenamedTo] = useState('')
  const [renamePlan, setRenamePlan] = useState<any>(null)
  const [openVersion, setOpenVersion] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDesc, setCreateDesc] = useState('')
  const [pendingAction, setPendingAction] = useState<{ title: string; body: string; run: () => Promise<void> | void } | null>(null)

  // Market state
  const [market, setMarket] = useState<any[]>([])
  const [marketLoading, setMarketLoading] = useState(false)
  const [marketQuery, setMarketQuery] = useState('')
  const [marketInput, setMarketInput] = useState('')
  const [localDir, setLocalDir] = useState('')
  const [spec, setSpec] = useState<Record<string, unknown> | null>(null)
  const [preview, setPreview] = useState<any>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewView, setPreviewView] = useState<'desc' | 'skill' | 'files' | 'rules' | 'readme'>('skill')
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string; binary?: boolean } | null>(null)
  const [stagedList, setStagedList] = useState<any[] | null>(null)
  const [stagedOpen, setStagedOpen] = useState<any>(null)
  const [installTarget, setInstallTarget] = useState<typeof TARGET_ROOTS[number]>('user-dsh')
  const [overwrite, setOverwrite] = useState(false)
  const archiveInput = useRef<HTMLInputElement | null>(null)
  // Trash state
  const [trashPreviews, setTrashPreviews] = useState<Record<string, any>>({})

  const signature = useMemo(() => skillOverviewSignature(overview), [overview])
  const refreshOverview = useCallback(async (silent = false): Promise<any | undefined> => {
    const mine = ++ticket.current
    if (!silent) setLoadError(null)
    try {
      const value = await client.skillsOverview()
      if (!alive.current || mine !== ticket.current) return undefined
      setOverview((previous: any) => skillOverviewSignature(previous) === skillOverviewSignature(value) && previous !== null ? previous : value)
      setLoadError(null)
      return value
    } catch (reason) {
      if (alive.current && mine === ticket.current) setLoadError(errorText(reason))
      return undefined
    }
  }, [client])

  useEffect(() => { if (!active) return; void refreshOverview() }, [active, client, props.refreshKey, refreshOverview])

  // The selected skill follows the latest overview (hash changes after edits made elsewhere), keeping the draft if the hash is unchanged.
  const rows: SkillRowLike[] = useMemo(() => Array.isArray(overview?.skills) ? overview.skills : [], [overview])
  const roots: SkillRootLike[] = useMemo(() => Array.isArray(overview?.roots) ? overview.roots : [], [overview])
  const groups = useMemo(() => groupSkillsForView(rows, roots, query, collapsed), [rows, roots, query, collapsed])
  const selectedRow = useMemo(() => rows.find(r => r.root + ':' + r.key === selectedKey), [rows, selectedKey])

  const loadSelected = useCallback(async (item: { root: string; key: string; workspace?: string }) => {
    const mine = ++ticket.current
    setBusy(true); setError(null); setNotice(null)
    try {
      const value = await client.skillRead({ target: { root: item.root, key: item.key, ...(item.workspace ? { workspace: item.workspace } : {}) } })
      if (!alive.current || mine !== ticket.current) return
      setSelected(value); setContent(value.content ?? ''); setFileDrafts({}); setFileView(null); setRenamePlan(null); setRenamedTo(''); setOpenVersion(null); setEditTab('skill')
      setSelectedKey(item.root + ':' + item.key)
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }, [client])

  // Reload the selected skill when the overview says its hash changed (e.g. after switching a toggle).
  const lastLoadedHash = useRef<string | undefined>(undefined)
  useEffect(() => { if (selected !== null) lastLoadedHash.current = selected.hash }, [selected?.hash])
  // When the user clicks another skill, load it. A skill selected earlier keeps its editor draft until the user reloads.

  const dirty = selected !== null && (content !== selected.content || Object.keys(fileDrafts).length > 0)
  const overLimit = selected !== null && byteLength(content) > 64 * 1024
  const targetKey = (row: any) => ({ root: row.root, key: row.key, ...(row.workspace ? { workspace: row.workspace } : {}) })

  const write = async (operation: string, extra: Record<string, unknown> = {}, row: any = selected): Promise<any | undefined> => {
    if (row === null || row === undefined || busy) return undefined
    const mine = ++ticket.current
    setBusy(true); setError(null); setNotice(null)
    try {
      const input: Record<string, unknown> = { target: targetKey(row), expectedHash: row.hash, allowLinks, ...extra }
      const value: any = await client.skillOp(operation, input)
      if (!alive.current || mine !== ticket.current) return undefined
      if (selected !== null && selected.root === row.root && selected.key === row.key) {
        if (value && typeof value === 'object' && typeof value.content === 'string') {
          setSelected(value); setContent(value.content); setFileDrafts({}); setFileView(null)
        }
      }
      if (operation === 'save') setNotice(t.saved ?? '已保存。')
      await refreshOverview(true)
      return value
    } catch (reason) { if (alive.current) setError(errorText(reason)); return undefined } finally { if (alive.current) setBusy(false) }
  }

  const saveSkill = async () => {
    if (!selected || overLimit) return
    const files: Record<string, string> = {}
    for (const [path, text] of Object.entries(fileDrafts)) files[path] = encodeBase64(text)
    const extra: Record<string, unknown> = { confirm: true, content, ...(Object.keys(files).length === 0 ? {} : { files }) }
    const value = await write('save', extra)
    if (value !== undefined) setNotice(t.saved ?? '已保存。')
  }

  const toggleSwitch = async (field: 'modelInvocable' | 'userInvocable') => {
    if (!selected) return
    const next = nextInvocation(selected.invocation, field)
    if (dirty) { setError('有未保存的正文修改。请先保存或放弃修改，再切换开关（开关会重写文件并留下历史）。'); return }
    const value = await write('invocation', { modelInvocable: next.modelInvocable, userInvocable: next.userInvocable, confirm: true })
    if (value !== undefined) setNotice(t.saved ?? '已保存。')
  }

  const requestTrash = () => { if (!selected) return; void write('remove', { confirm: true }) }
  const reviewRename = async () => {
    if (!selected || !renamedTo.trim() || busy) return
    const mine = ++ticket.current; setBusy(true); setError(null); setNotice(null)
    try {
      const plan: any = await client.skillOp('rename', { target: targetKey(selected), expectedHash: selected.hash, allowLinks, nextName: renamedTo.trim() })
      if (alive.current && mine === ticket.current) setRenamePlan(plan)
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const confirmRename = async () => {
    if (!selected || !renamePlan || busy) return
    const mine = ++ticket.current; setBusy(true); setError(null)
    try {
      const value: any = await client.skillOp('rename', { target: targetKey(selected), expectedHash: renamePlan.expectedHash, allowLinks, nextName: renamePlan.to, confirm: true })
      if (!alive.current || mine !== ticket.current) return
      setSelected(value); setContent(value.content ?? ''); setRenamedTo(''); setRenamePlan(null); setSelectedKey(value.root + ':' + value.key); setFileDrafts({}); setFileView(null); setNotice(t.saved ?? '已改名。')
      await refreshOverview(true)
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const rollback = async (version: any) => {
    if (!selected || busy) return
    if (!window.confirm(t.rollbackConfirm)) return
    const value = await write('rollback', { versionId: version.id, confirm: true })
    if (value !== undefined) { setRenamePlan(null); setOpenVersion(null); setNotice(t.rolledBack ?? '已回滚。') }
  }
  const viewFile = async (path: string) => {
    if (!selected || busy) return
    try {
      const value: any = await client.skillFile({ target: targetKey(selected) }, path)
      setFileView({ path, content: value.content ?? '', ...(value.binary === true ? { binary: true } : {}) })
      if (value.binary !== true) setFileDrafts(d => ({ ...d, [path]: value.content ?? '' }))
    } catch (reason) { setError(errorText(reason)) }
  }
  const createSkill = async () => {
    if (busy || !writable) return
    const name = createName.trim(); const description = createDesc.trim() || name
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) { setError(t.nameLabel); return }
    const mine = ++ticket.current; setBusy(true); setError(null)
    try {
      const value: any = await client.skillOp('save', { target: { root: 'user-dsh', key: name }, expectedHash: '', confirm: true, content: `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${name}\n\n## 步骤\n\n- \n\n## 验证\n\n- \n` })
      if (!alive.current || mine !== ticket.current) return
      setSelected(value); setContent(value.content); setSelectedKey(value.root + ':' + value.key); setCreating(false); setCreateName(''); setCreateDesc(''); setNotice(t.created); await refreshOverview(true)
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }

  // ---- Market ----
  const loadMarket = useCallback(async () => {
    setMarketLoading(true)
    try { const value: any = await client.skillMarket(); if (alive.current) setMarket(Array.isArray(value?.items) ? value.items : []) }
    catch (reason) { if (alive.current) setPreviewError(errorText(reason)) }
    finally { if (alive.current) setMarketLoading(false) }
  }, [client])
  useEffect(() => { if (active && tab === 'market') void loadMarket() }, [active, tab, loadMarket])

  const loadStaged = useCallback(async () => {
    try { const value = await client.skillStaged(); if (alive.current) setStagedList(Array.isArray(value) ? value : []) }
    catch (reason) { if (alive.current) setError(errorText(reason)) }
  }, [client])
  // Refresh the staging list whenever the market tab opens while active.
  useEffect(() => { if (active && tab === 'market') void loadStaged() }, [active, tab, loadStaged])

  const runPreview = async (nextSpec: Record<string, unknown>) => {
    if (busy || previewLoading) return
    setPreviewLoading(true); setPreviewError(null); setPreview(null); setPreviewFile(null); setPreviewView('skill'); setOverwrite(false); setSpec(nextSpec)
    try {
      const value: any = await client.skillPreview(nextSpec)
      if (alive.current) { setPreview(value); setPreviewView('skill') }
    } catch (reason) { if (alive.current) setPreviewError(errorText(reason)) }
    finally { if (alive.current) setPreviewLoading(false) }
  }
  const previewFromInput = () => {
    const text = marketInput.trim(); if (text === '' || /^[A-Za-z]:[\\/]/u.test(text)) return
    void runPreview({ repo: text })
  }
  const previewFeatured = (item: any) => { setMarketInput(item.repository + (item.path ? '/' + item.path : '')); void runPreview({ id: item.id }) }
  const previewLocalDir = () => { if (localDir.trim() !== '') void runPreview({ localPath: localDir.trim() }) }
  const previewLocalArchive = async (event: any) => {
    const file: File | undefined = event?.target?.files?.[0]; event.target.value = ''
    if (!file) return
    if (file.size > 16 * 1024 * 1024) { setPreviewError('本地压缩包超过 16 MiB 上限'); return }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error ?? new Error('读取文件失败')); reader.readAsDataURL(file) })
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
      setMarketInput(file.name); await runPreview({ archive: base64 })
    } catch (reason) { setPreviewError(errorText(reason)) }
  }
  const stagePreview = async () => {
    if (!spec || busy || previewLoading) return
    setBusy(true); setPreviewError(null)
    try {
      const value: any = await client.skillOp('stage', { ...spec, confirm: true })
      if (!alive.current) return
      setPreview(null); setSpec(null); setStagedOpen(value); setInstallTarget('user-dsh'); await loadStaged(); setNotice(t.stagedDone ?? '已下载到暂存区（尚未启用）。')
    } catch (reason) { if (alive.current) setPreviewError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const discardStaged = async (item: any) => {
    if (busy) return
    setBusy(true); setError(null)
    try { await client.skillOp('discard-staged', { id: item.id }); if (alive.current) { setStagedOpen(null); setNotice(t.stagedCleared); await loadStaged() } }
    catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const overwriteSafe = (item: any) => {
    if (!item || typeof item.name !== 'string') return false
    const target = installTarget
    if (target === 'user-dsh' && Array.isArray(overview?.skills)) return overview.skills.some((s: any) => s.root === 'user-dsh' && s.key === item.name)
    return false
  }
  const installStaged = async () => {
    const item = stagedOpen; if (!item || busy || previewLoading) return
    if (!writable) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const value: any = await client.skillOp('install', { id: item.id, confirm: true, overwrite: overwrite === true, root: installTarget, allowLinks: true })
      if (!alive.current) return
      setStagedOpen(null); setOverwrite(false); await refreshOverview(true); await loadStaged()
      setSelected(value); setSelectedKey(value.root + ':' + value.key); setContent(value.content ?? ''); setFileDrafts({}); setTab('library')
      setNotice(t.installDone + '：' + (value.installed?.path ? t.installedAt(value.installed.path) : ''))
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  // Moving the staged confirmation changes which root is checked for a same-name skill, so the box starts unchecked.
  useEffect(() => { setOverwrite(false) }, [stagedOpen?.id, installTarget])

  // ---- Trash ----
  const trash: any[] = Array.isArray(overview?.trash) ? overview.trash : []
  const reviewTrash = async (item: any) => {
    try { const value: any = await client.skillTrashPreview({ id: item.id, ...(item.workspace ? { workspace: item.workspace } : {}) }); if (alive.current) setTrashPreviews(p => ({ ...p, [item.id]: value })) }
    catch (reason) { setError(errorText(reason)) }
  }
  const restoreTrash = async (item: any) => {
    if (busy) return
    try {
      const plan: any = trashPreviews[item.id] ?? await client.skillTrashPreview({ id: item.id, ...(item.workspace ? { workspace: item.workspace } : {}) })
      if (plan.conflict) { setError(t.trashConflict); return }
      setBusy(true); await client.skillOp('restore', { id: item.id, name: plan.key, confirm: true, ...(item.workspace ? { workspace: item.workspace } : {}) })
      if (alive.current) { setNotice(t.restoreDone); setTrashPreviews(p => { const { [item.id]: _, ...rest } = p; return rest }); await refreshOverview(true) }
    } catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const purgeTrash = async (item: any) => {
    if (busy) return
    setBusy(true)
    try { await client.skillOp('purge', { id: item.id, confirm: true }); if (alive.current) { setNotice(t.purged); await refreshOverview(true) } }
    catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }
  const emptyTrash = async () => {
    if (busy) return
    setBusy(true)
    try { await client.skillOp('empty-trash', { confirm: true }); if (alive.current) { setNotice(t.purged); await refreshOverview(true) } }
    catch (reason) { if (alive.current) setError(errorText(reason)) } finally { if (alive.current) setBusy(false) }
  }

  const ask = (title: string, body: string, run: () => Promise<void> | void) => setPendingAction({ title, body, run })
  const confirmPending = async () => { const action = pendingAction; setPendingAction(null); if (action) await action.run() }
  const persistCollapsed = (kind: string) => setCollapsed(previous => { const next = toggleCollapsed(previous, kind); saveSkillUiState(writeStorage, 'collapsed', next); return next })
  const rememberSwitchHint = () => { setHideSwitchHint(true); saveSkillUiState(writeStorage, 'hideSwitchHint', true) }

  const lang = String(props.locale ?? 'zh').toLowerCase().startsWith('en') ? 'en' : 'zh'
  const rootLabel = (kind: string): string => { const entry = SKILL_ROOT_LABEL[kind as SkillRootKind]; return entry ? entry[lang] : kind }
  const marketItems = market.filter((m: any) => marketQuery.trim() === '' || `${m.name} ${m.title ?? ''} ${m.description} ${m.repository} ${(m.tags ?? []).join(' ')}`.toLowerCase().includes(marketQuery.trim().toLowerCase()))
  const previewFiles: any[] = Array.isArray(preview?.files) ? preview.files : []
  const previewBytes = previewFiles.reduce((n, f) => n + (f.bytes ?? 0), 0)
  const installReason = installBlockedReason({ writable, busy, staged: stagedOpen ?? undefined, overwrite, targetExists: installTarget === 'user-dsh' ? overwriteSafe(stagedOpen) : false })

  return <section className={css.page} aria-label={t.title} data-testid="skills-manager-page">
    <header className={css.header}>
      <div>
        <h2 className={css.title}>{t.title}</h2>
        <p className={css.intro}>{t.intro}</p>
      </div>
      <div className={css.row}>
        <button type="button" className={css.button} disabled={busy} onClick={() => { void refreshOverview(); if (tab === 'market') { void loadMarket(); void loadStaged() } }}>{t.refresh}</button>
      </div>
    </header>
    <div className={css.tabs} role="tablist" aria-label={t.title}>
      {SKILL_TABS.map(entry => <button key={entry.id} type="button" role="tab" className={css.tab} aria-selected={tab === entry.id} onClick={() => { setTab(entry.id); setError(null); setNotice(null) }}>{t.tabs[entry.id]}</button>)}
    </div>
    {loadError !== null && <div className={css.error} role="alert">{t.curlError}（{loadError}）<button type="button" className={css.button} onClick={() => { void refreshOverview() }}>{t.retry}</button></div>}
    {error !== null && <div className={css.error} role="alert">{error}</div>}
    {notice !== null && <p className={css.notice} role="status">{notice}</p>}

    {tab === 'library' && <div className={css.columns}>
      <div className={css.listPane}>
        <label className={css.field}>{t.searchSkills}
          <input className={css.input} type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label={t.searchSkills} />
        </label>
        {!writable && <p className={css.muted}>只读 · {t.readonlyNote}</p>}
        {overview === null && loadError === null && <p className={css.muted}>{t.reading}</p>}
        {overview !== null && rows.length === 0 && <p className={css.muted}>{t.noSkills}</p>}
        {overview !== null && rows.length > 0 && groups.every(g => g.skills.length === 0) && <p className={css.muted}>{t.noMatch}</p>}
        {groups.map(group => {
          const open = !group.collapsed
          return <section key={group.root.kind} className={css.group} aria-label={rootLabel(group.root.kind)}>
            <button type="button" className={css.groupHeader} aria-expanded={open} onClick={() => persistCollapsed(group.root.kind)}>
              <span className={css.chevron} data-open={open} aria-hidden="true">▸</span>
              <span className={css.groupTitle}>{rootLabel(group.root.kind)}</span>
              <span className={css.badge}>{t.groupCount(group.skills.length)}</span>
              <span className={css.groupPath}>{group.root.path}</span>
            </button>
            {open && <div className={css.groupBody}>
              {group.skills.length === 0 && <p className={css.muted}>{group.root.exists ? '（空）' : '（目录尚未创建）'}</p>}
              {group.skills.map((item: any) => <button key={item.root + ':' + item.key} type="button" className={css.rowButton} aria-pressed={selectedKey === item.root + ':' + item.key} data-skill={item.key} onClick={() => { void loadSelected(item) }}>
                <span className={css.rowName}>{item.name}
                  {item.linked === true && <span className={css.badge}>{item.linked ? '链接' : ''}</span>}
                  {item.readOnly === true && item.linked !== true && <span className={css.badge}>只读</span>}
                  {item.shadowedBy && <span className={css.badge + ' ' + css.warnBadge} aria-label={t.shadowed}>{lang === 'zh' ? '被覆盖' : 'shadowed'}</span>}
                  {item.large === true && <span className={css.badge + ' ' + css.warnBadge}>{t.large}</span>}
                  {item.invocation?.modelInvocable === false && <span className={css.badge + ' ' + css.warnBadge}>{lang === 'zh' ? '模型已停用' : 'model off'}</span>}
                  {item.invocation?.userInvocable === false && <span className={css.badge}>{lang === 'zh' ? '斜杠菜单已隐藏' : 'slash hidden'}</span>}
                </span>
                <span className={css.rowDesc} title={item.description}>{item.description}</span>
                <span className={css.muted}>{t.readableSize(item.bytes)} · {t.resourcesLabel(item.resources ?? 0)}</span>
              </button>)}
            </div>}
          </section>
        })}
        <div className={css.panel}>
          {!creating
            ? <button type="button" className={css.button} disabled={!writable || busy} onClick={() => { setCreating(true); setSelected(null); setSelectedKey(null); setError(null); setNotice(null) }}>{t.createTitle}</button>
            : <form onSubmit={event => { event.preventDefault(); void createSkill() }}>
              <h3 className={css.title} style={{ fontSize: 14 }}>{t.createTitle}</h3>
              <p className={css.muted}>{t.createHint}</p>
              <label className={css.field}>{t.nameLabel}<input className={css.input} value={createName} onChange={event => setCreateName(event.target.value)} placeholder="my-skill" aria-label={t.nameLabel} /></label>
              <label className={css.field}>{t.descLabel}<input className={css.input} value={createDesc} onChange={event => setCreateDesc(event.target.value)} aria-label={t.descLabel} /></label>
              <div className={css.row}><button type="submit" className={css.button + ' ' + css.primary} disabled={!writable || busy}>{t.createButton}</button><button type="button" className={css.button} onClick={() => setCreating(false)}>{t.cancel}</button></div>
            </form>}
        </div>
      </div>

      {selected !== null && !creating && <div className={css.detailPane}>
        <div className={css.panel}>
          <div className={css.row} style={{ justifyContent: 'space-between' }}>
            <h3 className={css.title} style={{ fontSize: 16 }}>{selected.name}</h3>
            <span className={css.badge}>{rootLabel(selected.root)}</span>
          </div>
          <p className={css.muted} style={{ margin: 0 }}>{selected.description}</p>
          <p className={css.muted} style={{ margin: 0 }}><Tooltip label={String(selected.path)}><span>{selected.path}</span></Tooltip> · {t.readableSize(selected.bytes)} · {t.resourcesLabel(selected.resources ?? 0)} · {t.at(selected.modifiedAt)}</p>
          {selected.shadowedBy && <p className={css.warningLine}>{t.shadowed}：{t.shadowedHint(selected.shadowedBy)}</p>}
          {selected.linked === true && <div className={css.warningLine}>
            <strong>{t.linked}</strong> — {t.linkedHint}
            <div><label className={css.row}><input type="checkbox" checked={allowLinks} onChange={event => setAllowLinks(event.target.checked)} />{t.allowLinks}</label></div>
          </div>}
          {selected.root === 'custom' && <p className={css.muted}>{t.readonlyNote}</p>}
          {selected.large === true && <p className={css.warningLine}>{t.large}：整包备份超过 16 MiB 或 1024 个文件时，保存只按改动路径做范围备份；开关、回收站等需要整包备份的操作会被拒绝。</p>}
          <div className={css.switchRow} role="group" aria-label="技能开关">
            <button type="button" role="switch" aria-checked={selected.invocation?.modelInvocable !== false} aria-label={t.modelSwitch} className={css.switch} disabled={!writable || busy || selected.root === 'custom' || (selected.linked === true && !allowLinks) || dirty} onClick={() => { void toggleSwitch('modelInvocable') }}>{selected.invocation?.modelInvocable !== false ? t.modelOn : t.modelOff}</button>
            <button type="button" role="switch" aria-checked={selected.invocation?.userInvocable !== false} aria-label={t.userSwitch} className={css.switch} disabled={!writable || busy || selected.root === 'custom' || (selected.linked === true && !allowLinks) || dirty} onClick={() => { void toggleSwitch('userInvocable') }}>{selected.invocation?.userInvocable !== false ? t.userOn : t.userOff}</button>
          </div>
          {dirty && <p className={css.muted}>{t.unsaved} — 请先保存或重新载入，再切换开关。</p>}
          {!hideSwitchHint && <div className={css.warningLine} role="note">
            <strong>{t.switchWarningTitle}</strong><div>{t.switchWarning}</div>
            <button type="button" className={css.button} onClick={rememberSwitchHint}>{t.okGotit}</button>
          </div>}
        </div>

        <div className={css.panel}>
          <div className={css.subtabs} role="tablist" aria-label={selected.name}>
            {(['skill', 'files', 'history'] as const).map(id => <button key={id} type="button" role="tab" className={css.subtab} aria-selected={editTab === id} onClick={() => setEditTab(id)}>{id === 'skill' ? t.editTab : id === 'files' ? `${t.filesTab} (${selected.files?.length ?? 0})` : `${t.historyTab} (${selected.versions?.length ?? 0})`}</button>)}
          </div>
          {editTab === 'skill' && <>
            <label className={css.field}>{t.editorLabel}
              <textarea className={css.textarea} aria-label={t.editorLabel} rows={16} value={content} onChange={event => setContent(event.target.value)} spellCheck={false} />
            </label>
            <p className={overLimit ? css.error : css.muted}>{t.chars(content.length, byteLength(content))}{overLimit ? ' · ' + t.overLimit : ''}{dirty ? ' · ' + t.unsaved : ''}</p>
            <div className={css.row}>
              <button type="button" className={css.button + ' ' + css.primary} disabled={!writable || busy || !dirty || overLimit || selected.root === 'custom' || (selected.linked === true && !allowLinks)} onClick={() => { void saveSkill() }}>{busy ? t.saving : t.save}</button>
              <button type="button" className={css.button} disabled={busy || !dirty} onClick={() => { setContent(selected.content); setFileDrafts({}); setFileView(null) }}>{lang === 'zh' ? '放弃未保存的修改' : 'Discard changes'}</button>
            </div>
          </>}
          {editTab === 'files' && <>
            <p className={css.muted}>{t.filesHint}</p>
            {(selected.files ?? []).length === 0 && <p className={css.muted}>{t.noFiles}</p>}
            <div className={css.fileList}>
              {(selected.files ?? []).map((file: any) => <div key={file.path} className={css.fileItem}>
                <button type="button" className={css.fileButton} aria-pressed={fileView?.path === file.path} onClick={() => { void viewFile(file.path) }}>{file.path}</button>
                <span className={css.muted}>{t.readableSize(file.bytes)} · {file.hash?.slice(0, 12)}</span>
              </div>)}
            </div>
            {fileView !== null && <div>
              <strong>{fileView.path}</strong>
              {fileView.binary === true ? <p className={css.muted}>{t.fileTooBig}</p> : <textarea className={css.textarea} aria-label={fileView.path} rows={8} value={fileDrafts[fileView.path] ?? fileView.content} onChange={event => setFileDrafts(d => ({ ...d, [fileView.path]: event.target.value }))} spellCheck={false} />}
            </div>}
            {Object.keys(fileDrafts).length > 0 && <div className={css.row}>
              <button type="button" className={css.button + ' ' + css.primary} disabled={!writable || busy || overLimit || selected.root === 'custom' || (selected.linked === true && !allowLinks)} onClick={() => { void saveSkill() }}>{busy ? t.saving : t.save}</button>
              <button type="button" className={css.button} disabled={busy} onClick={() => { setFileDrafts({}); setFileView(null) }}>{lang === 'zh' ? '放弃未保存的修改' : 'Discard changes'}</button>
            </div>}
          </>}
          {editTab === 'history' && <>
            <p className={css.muted}>{t.historyHint}</p>
            {(selected.versions ?? []).length === 0 && <p className={css.muted}>{t.noHistory}</p>}
            {(selected.versions ?? []).map((version: any) => <article key={version.id} className={css.version}>
              <div className={css.row} style={{ justifyContent: 'space-between' }}>
                <strong>{t.versionReason(version.reason)}</strong><span className={css.muted}>{t.at(version.at)}</span>
              </div>
              {Array.isArray(version.scoped)
                ? <div className={css.warningLine}><strong>{t.scoped}</strong>：{t.scopedHint(version.scoped)}{Array.isArray(version.absent) ? ' ' + t.restoreDeleted(version.absent) : ''}</div>
                : <span className={css.muted}>{t.readableSize(version.bytes)}</span>}
              <div className={css.row}>
                <button type="button" className={css.button} onClick={() => setOpenVersion(openVersion === version.id ? null : version.id)}>{openVersion === version.id ? t.hideVersion : t.showVersion}</button>
                <button type="button" className={css.button} disabled={!writable || busy || selected.root === 'custom' || (selected.linked === true && !allowLinks)} onClick={() => { void rollback(version) }}>{t.rollback}</button>
              </div>
              {openVersion === version.id && <pre className={css.pre}>{version.content}</pre>}
            </article>)}
          </>}
        </div>

        <div className={css.panel}>
          <h3 className={css.title} style={{ fontSize: 14 }}>{t.renameTitle}</h3>
          <p className={css.muted}>{t.renameHint}</p>
          <div className={css.row}>
            <input className={css.input} style={{ flex: '1 1 200px' }} aria-label={t.renameTitle} placeholder={t.renamePlaceholder} value={renamedTo} onChange={event => { setRenamedTo(event.target.value); setRenamePlan(null) }} disabled={selected.linked === true} />
            <button type="button" className={css.button} disabled={!writable || busy || selected.linked === true || renamedTo.trim() === '' || selected.layout !== 'bundle' || (selected.linked === true && !allowLinks)} onClick={() => { void reviewRename() }}>{t.renamePreview}</button>
          </div>
          {renamePlan !== null && <div role="region" aria-label={t.renameImpact}>
            <p>{t.renamePlan(renamePlan.from, renamePlan.to)}</p>
            <ol>{(renamePlan.changes ?? []).map((change: any, index: number) => <li key={index}>{change.kind === 'move-directory' ? `${t.moveDirectory}：${change.from} → ${change.to}` : change.kind === 'update-frontmatter' ? `${t.updateFrontmatter}：${change.path} ${t.field(change.field)} ${change.before} → ${change.after}` : `${t.updatePath}：${typeof change.from === 'string' ? change.from + ' → ' : ''}${change.to}`}</li>)}</ol>
            <div className={css.row}><button type="button" className={css.button + ' ' + css.primary} disabled={busy || !writable} onClick={() => { void confirmRename() }}>{t.renameConfirm}</button><button type="button" className={css.button} onClick={() => setRenamePlan(null)}>{t.cancel}</button></div>
          </div>}
          <hr className={css.divider} />
          <div className={css.row}>
            <button type="button" className={css.button + ' ' + css.danger} disabled={!writable || busy || selected.root === 'custom' || (selected.linked === true && !allowLinks)} onClick={() => ask(t.confirmTrash, '', () => { requestTrash() })}>{t.moveTrash}</button>
          </div>
        </div>
      </div>}
    </div>}

    {tab === 'market' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p className={css.intro}>{t.marketIntro}</p>
      <p className={css.warningLine}>{SKILL_THIRD_PARTY_NOTICE}</p>
      <div className={css.panel}>
        <label className={css.field}>{t.marketInput}
          <input className={css.input} type="text" value={marketInput} aria-label={t.marketInput} placeholder={t.marketInputPlaceholder} onChange={event => setMarketInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') previewFromInput() }} />
        </label>
        <div className={css.row}>
          <button type="button" className={css.button + ' ' + css.primary} disabled={busy || previewLoading || marketInput.trim() === ''} onClick={previewFromInput}>{t.pick}</button>
        </div>
        <div className={css.twoCol}>
          <label className={css.field}>{t.localDirectory}
            <input className={css.input} type="text" value={localDir} placeholder={t.localDirectoryPlaceholder} aria-label={t.localDirectory} onChange={event => setLocalDir(event.target.value)} />
          </label>
          <button type="button" className={css.button} disabled={busy || previewLoading || localDir.trim() === ''} onClick={previewLocalDir}>{t.pick}</button>
          <label className={css.field}>{t.localArchive}
            <input ref={archiveInput} className={css.input} type="file" accept=".zip,.gz,.tgz,.tar.gz" aria-label={t.localArchive} onChange={event => { void previewLocalArchive(event) }} />
          </label>
        </div>
        <p className={css.muted}>{t.marketRule}</p>
      </div>

      <div className={css.panel}>
        <div className={css.row} style={{ justifyContent: 'space-between' }}>
          <h3 className={css.title} style={{ fontSize: 15 }}>{t.featured} <span className={css.badge}>{market.length}</span></h3>
          <input className={css.input} style={{ maxWidth: 260 }} type="search" value={marketQuery} placeholder={t.searchMarket} aria-label={t.searchMarket} onChange={event => setMarketQuery(event.target.value)} />
        </div>
        <p className={css.muted}>{t.featuredHint}</p>
        {marketLoading && market.length === 0 && <p className={css.muted}>{t.marketLoading}</p>}
        {!marketLoading && market.length > 0 && marketItems.length === 0 && <p className={css.muted}>{t.marketNone}</p>}
        <div className={css.fileList}>
          {marketItems.map((item: any) => <div key={item.id} className={css.marketItem}>
            <div className={css.marketMeta}>
              <strong>{item.title || item.name}</strong>
              <span className={css.muted}>{item.description}</span>
              <span className={css.muted}>{item.source}{item.path ? '/' + item.path : ''}{item.ref && item.ref !== 'main' ? ' @' + item.ref : ''}</span>
            </div>
            <div className={css.row}>
              <button type="button" className={css.button} disabled={busy || previewLoading} onClick={() => setMarketInput(item.repository + (item.path ? '/' + item.path : ''))}>{t.useRepo}</button>
              <button type="button" className={css.button + ' ' + css.primary} disabled={busy || previewLoading} onClick={() => previewFeatured(item)}>{t.useId}</button>
            </div>
          </div>)}
        </div>
      </div>

      <div className={css.panel}>
        <h3 className={css.title} style={{ fontSize: 15 }}>{t.stagedTitle} {stagedList !== null && <span className={css.badge}>{stagedList.length}</span>}</h3>
        {stagedList !== null && stagedList.length === 0 && <p className={css.muted}>{t.stagedEmpty}</p>}
        {(stagedList ?? []).map((item: any) => <div key={item.id} className={css.marketItem}>
          <div className={css.marketMeta}>
            <strong>{item.name} <span className={css.badge}>{t.stages}</span></strong>
            <span className={css.muted}>{stagedSourceLabel(item)} · {t.filesCount(item.files?.length ?? 0)}</span>
            <span className={css.muted}>{item.id}</span>
          </div>
          <div className={css.row}>
            <button type="button" className={css.button + ' ' + css.primary} disabled={busy || !writable} onClick={() => { setStagedOpen(item); setOverwrite(false) }}>{t.installFromStaged}</button>
            <button type="button" className={css.button + ' ' + css.danger} disabled={busy} onClick={() => ask(t.discardWarning, t.discardConfirm, () => { void discardStaged(item) })}>{t.discard}</button>
          </div>
        </div>)}
      </div>
    </div>}

    {tab === 'trash' && <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <p className={css.muted}>{t.trashHint}</p>
      {trash.length === 0 && <p className={css.muted}>{t.trashEmpty}</p>}
      {trash.map((item: any) => <div key={item.id} className={css.panel}>
        <div className={css.row} style={{ justifyContent: 'space-between' }}>
          <strong>{item.name}</strong><span className={css.muted}>{t.trashKey}: {item.key}{item.layout === 'flat' ? '.md' : '/'}</span>
        </div>
        <span className={css.muted}>{t.trashAt}: {t.at(item.at)} · {t.trashBytes}: {t.readableSize(item.bytes)} · {item.rootPath ?? item.root}</span>
        {trashPreviews[item.id] && <div className={css.muted}>→ {trashPreviews[item.id].target}{trashPreviews[item.id].conflict ? ' · ' + t.trashConflict : ''}</div>}
        <div className={css.row}>
          {trashPreviews[item.id] === undefined && <button type="button" className={css.button} disabled={!writable || busy} onClick={() => { void reviewTrash(item) }}>{t.restoreReview}</button>}
          <button type="button" className={css.button + ' ' + css.primary} disabled={!writable || busy} onClick={() => { void restoreTrash(item) }}>{t.restore}</button>
          <button type="button" className={css.button + ' ' + css.danger} disabled={!writable || busy} onClick={() => ask(t.confirmTrash === '' ? '' : t.purgeConfirm, '', () => { void purgeTrash(item); setNotice(t.purged) })}>{t.purge}</button>
        </div>
      </div>)}
      {trash.length > 1 && <div className={css.row}><button type="button" className={css.button + ' ' + css.danger} disabled={!writable || busy} onClick={() => ask(t.emptyTrashConfirm, '', () => { void emptyTrash() })}>{t.emptyTrash}</button></div>}
    </div>}

    {previewLoading && <div className={css.panel} role="status">{t.previewLoading}</div>}
    {previewError !== null && <div className={css.error} role="alert">{previewError}
      {spec !== null && <button type="button" className={css.button} onClick={() => { void runPreview(spec) }}>{t.retry}</button>}
    </div>}
    {preview !== null && <div className={css.panel} role="region" aria-label={t.previewTitle} data-testid="skill-preview">
      <div className={css.row} style={{ justifyContent: 'space-between' }}>
        <h3 className={css.title} style={{ fontSize: 16 }}>{t.previewTitle}：{preview.title || preview.name}</h3>
        <button type="button" className={css.button} onClick={() => { setPreview(null); setSpec(null); setPreviewFile(null) }}>{t.close}</button>
      </div>
      <p className={css.warningLine}><strong>{SKILL_THIRD_PARTY_NOTICE}</strong></p>
      <div className={css.row}>
        <span className={css.badge}>{preview.source}</span>
        <span className={css.muted}>{t.previewPath}: {preview.path || '/'}</span>
        <span className={css.muted}>{t.previewSize(previewFiles.length, previewBytes)}</span>
        {preview.existing && <span className={css.badge + ' ' + css.warnBadge}>{t.stagedExisting}</span>}
      </div>
      <p className={css.intro} style={{ margin: 0 }}>{preview.description}</p>
      <div className={css.subtabs} role="tablist" aria-label={t.previewTitle}>
        {([['desc', t.previewDescription], ['skill', t.previewSkillMd], ['files', t.previewFiles], ['rules', t.previewRules]] as const).map(([id, label]) => <button key={id} type="button" role="tab" className={css.subtab} aria-selected={previewView === id} onClick={() => setPreviewView(id)}>{label}</button>)}
      </div>
      {previewView === 'desc' && <div><p>{preview.description}</p><p className={css.muted}>{t.previewSource}: {preview.source}</p></div>}
      {previewView === 'skill' && <>
        <p className={css.muted}>{t.previewFull}</p>
        <pre className={css.pre} data-testid="skill-preview-content">{preview.content}</pre>
      </>}
      {previewView === 'rules' && <p className={css.warningLine}>{SKILL_THIRD_PARTY_NOTICE}</p>}
      {previewView === 'files' && <div className={css.columns}>
        <div className={css.listPane} style={{ flex: '1 1 260px' }}>
          <p className={css.muted}>{t.previewFileHint}</p>
          <div className={css.fileList}>{previewFiles.map((file: any) => <div key={file.path} className={css.fileItem}>
            <button type="button" className={css.fileButton} aria-pressed={previewFile?.path === file.path} onClick={() => setPreviewFile({ path: file.path, content: typeof file.text === 'string' ? file.text : '', ...(file.binary === true || typeof file.text !== 'string' ? { binary: true } : {}) })}>{file.path}</button>
            <span className={css.muted}>{t.readableSize(file.bytes)} · {file.sha256?.slice(0, 12)} · {typeof file.text === 'string' && file.binary !== true ? t.text : t.binary}</span>
          </div>)}</div>
        </div>
        <div className={css.detailPane}>
          {previewFile === null ? <p className={css.muted}>{t.clickToView}</p> : previewFile.binary === true ? <p className={css.muted}>{t.fileNotText}</p> : <div><strong>{previewFile.path}</strong><pre className={css.pre} data-testid="preview-file-content">{previewFile.content}</pre></div>}
        </div>
      </div>}
      <p className={css.muted}>{t.previewMemory}</p>
      <div className={css.row}>
        <button type="button" className={css.button + ' ' + css.primary} disabled={!writable || busy || previewLoading} onClick={() => { void stagePreview() }}>{busy ? t.staging : t.stage}</button>
      </div>
    </div>}

    {stagedOpen !== null && <div className={css.panel} role="region" aria-label={t.stagedTitle}>
      <h3 className={css.title} style={{ fontSize: 15 }}>{t.stagedTitle}：{stagedOpen.name} <span className={css.badge}>{t.stages}</span></h3>
      <p className={css.intro} style={{ margin: 0 }}>{t.stagedNote}</p>
      <div className={css.row}>
        <span className={css.badge}>{stagedSourceLabel(stagedOpen)}</span>
        <span className={css.muted}>{t.filesCount(stagedOpen.files?.length ?? 0)}</span>
      </div>
      {previewView !== 'files' && stagedOpen.files !== undefined && <details><summary>{t.previewFiles} ({stagedOpen.files.length})</summary><ul>{stagedOpen.files.map((file: any) => <li key={file.path}>{file.path} · {t.readableSize(file.bytes)}</li>)}</ul></details>}
      <label className={css.field}>{t.target}
        <select className={css.input} value={installTarget} onChange={event => setInstallTarget(event.target.value as typeof TARGET_ROOTS[number])}>
          <option value="user-dsh">{t.targetUserDsh}</option>
          {props.workspaceId !== undefined && <option value="project-dsh">{t.targetProjectDsh}</option>}
          {props.workspaceId !== undefined && <option value="project-agents">{t.targetProjectAgents}</option>}
        </select>
      </label>
      {overwriteSafe(stagedOpen) && <label className={css.row}><input type="checkbox" checked={overwrite} onChange={event => setOverwrite(event.target.checked)} />{t.overwrite}</label>}
      {overwriteSafe(stagedOpen) && !overwrite && <p className={css.muted}>{t.overwriteNeeded}</p>}
      <p className={css.muted}>{t.installHint}</p>
      <div className={css.row}>
        <button type="button" className={css.button + ' ' + css.primary} disabled={installReason !== undefined} onClick={() => { void installStaged() }}>{busy ? t.progress : t.installConfirm}</button>
        <button type="button" className={css.button} disabled={busy} onClick={() => { setStagedOpen(null); setOverwrite(false) }}>{t.cancel}</button>
        <button type="button" className={css.button + ' ' + css.danger} disabled={busy} onClick={() => ask(t.discardWarning, t.discardConfirm, () => { void discardStaged(stagedOpen) })}>{t.discard}</button>
      </div>
      {installReason !== undefined && <p className={css.muted}>{installReason}</p>}
    </div>}

    {pendingAction !== null && <div className={css.backdrop} role="dialog" aria-modal="true" aria-label={pendingAction.title}>
      <div className={css.dialogBox}>
        <h3 className={css.dialogTitle}>{pendingAction.title}</h3>
        {pendingAction.body !== '' && <p>{pendingAction.body}</p>}
        <div className={css.row}>
          <button type="button" className={css.button + ' ' + css.primary} onClick={() => { void confirmPending() }}>{t.ok}</button>
          <button type="button" className={css.button} onClick={() => setPendingAction(null)}>{t.cancel}</button>
        </div>
      </div>
    </div>}
  </section>
}

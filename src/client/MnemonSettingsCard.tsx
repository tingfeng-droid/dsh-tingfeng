import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type JSX, type ReactNode } from 'react'
import {
  normalizeDisplayMode,
  type ClientConnectionHandle,
  type ClientSettingsScope,
  type Config,
  type InteractionConfig,
  type MemoryCompositionStatus,
} from "../host/protocol.ts"
import type { MemoryPluginEntryView } from '../host/view-protocol.ts'
import { MnemonClient } from './api.ts'
import { isRemoteConnection } from './remote-rpc.ts'
import { CompositionBoard, usePageTrail, type ComponentSettingsRenderer, type LayerSettings } from './CompositionBoard.tsx'
import { subscribeComponentPage, takeComponentPage } from './component-page-request.ts'
import { componentCopy } from './component-copy.ts'
import { useViewFeedback } from './view-feedback.tsx'
import { SelectRow, SettingRow, ToggleRow } from './settings-controls.tsx'
// Pure default literals mirrored from source-memory-spaces contracts, so the
// browser Starter bundle never imports src/host/config-values.ts (which loads
// Source runtime implementations into the Host only).
const DEFAULT_EMBEDDING_ENDPOINT = 'http://localhost:11434'
const DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text'
const DEFAULT_EMBEDDING_PROTOCOL = 'auto'
import { PanelActions, useLive, useScope, useStaged, WriteFailure } from './settings-panel.tsx'
import { TaskAgentModelRows, useTaskAgentModel } from './task-agent-model.tsx'
import { useViewStore } from './view-store.ts'
import css from './MnemonSettingsCard.module.css'
import { isRecord } from './is-record.ts'
import { translateZh, type MnemonTranslate } from './locales.ts'
import { MnemonPackSection, usePackTarget } from './MnemonPackSection.tsx'
import { MnemonStorageSection } from './MnemonStorageSection.tsx'
import type { MnemonDirectoryPicker } from './picker.ts'
import type { MnemonChangeSignal } from './change-signal.ts'
import type { MnemonComponentListSeat } from './component-list-seat.ts'


const EMBEDDING_FALLBACK = { enabled: false, endpoint: DEFAULT_EMBEDDING_ENDPOINT, model: DEFAULT_EMBEDDING_MODEL, apiKey: '', protocol: DEFAULT_EMBEDDING_PROTOCOL }

/** Staged text inputs with one Apply/Discard bar; drafts survive collapse toggles. */
function StagedTextFields(props: {
  fields: ReadonlyArray<{ key: string; id: string; label: string; value: string; type?: 'text' | 'number'; placeholder?: string }>
  disabled: boolean
  t: MnemonTranslate
  onSave: (values: Record<string, string>) => Promise<void>
}): JSX.Element {
  const initial = Object.fromEntries(props.fields.map(field => [field.key, field.value]))
  const staged = useStaged(initial, values => props.onSave(values))
  return <div className={css.rows}>
    {props.fields.map(field => <SettingRow key={field.key} title={field.label} htmlFor={field.id}>
      <input id={field.id} type={field.type ?? 'text'} value={staged.draft[field.key] ?? ''} disabled={props.disabled}
        placeholder={field.placeholder} onChange={event => staged.edit({ [field.key]: event.target.value })} />
    </SettingRow>)}
    <PanelActions dirty={staged.dirty} saving={staged.saving} failed={staged.failed} applied={staged.applied} invalid={null} disabled={props.disabled}
      note="" t={props.t} onDiscard={staged.discard} onApply={() => { void staged.apply() }} />
  </div>
}

function EmbeddingAdvancedFields(props: { scope: ClientSettingsScope<Config>; value: Config | undefined; disabled: boolean; t: MnemonTranslate }): JSX.Element {
  const saved = props.value?.embedding
  const endpoint = saved?.endpoint ?? EMBEDDING_FALLBACK.endpoint
  const model = saved?.model ?? EMBEDDING_FALLBACK.model
  return <StagedTextFields t={props.t} disabled={props.disabled}
    fields={[{ key: 'endpoint', id: 'mnemon-embedding-endpoint', label: props.t === translateZh ? '向量接口地址（endpoint）' : 'Embedding endpoint', value: endpoint },
      { key: 'model', id: 'mnemon-embedding-model', label: props.t === translateZh ? '向量模型（model）' : 'Embedding model', value: model }]}
    onSave={values => props.scope.mutate([{ op: 'set', path: ['embedding'], value: { ...EMBEDDING_FALLBACK, ...props.value?.embedding, endpoint: values.endpoint ?? endpoint, model: values.model ?? model } }])} />
}

function AdvancedWorkflowFields(props: {
  scope: ClientSettingsScope<Config>
  value: Config | undefined
  disabled: boolean
  connection: ClientConnectionHandle | undefined
  sessionId: string | undefined
  workspaceId: string | undefined
  t: MnemonTranslate
  zh: boolean
}): JSX.Element {
  const { scope, value, disabled, t, zh } = props
  const confirmWrites = useLive(value?.confirmMemoryWrites === true, async next => { await scope.mutate([{ op: 'set', path: ['confirmMemoryWrites'], value: next }]) })
  const cliFallback = useLive(value?.cliFallback?.enabled !== false, async next => {
    await scope.mutate([{ op: 'set', path: ['cliFallback'], value: { enabled: next, commandPath: value?.cliFallback?.commandPath ?? '' } }])
  })
  const taskAgent = useTaskAgentModel({ scope, connection: props.connection, sessionId: props.sessionId, workspaceId: props.workspaceId })
  const rq = value?.recallQuality
  const rt = value?.runtimeMemory
  const num = (raw: string, fallback: number): number => { const n = Number(raw); return Number.isFinite(n) ? n : fallback }
  return <>
    <ToggleRow id="mnemon-confirm-writes" label={t('config.confirmWrites')} hint={t('config.confirmWritesHint')} checked={confirmWrites.value} disabled={disabled} onChange={confirmWrites.set} />
    <ToggleRow id="mnemon-cli-fallback" label={zh ? '终端兜底包装脚本（cliFallback）' : 'Terminal fallback wrapper (cliFallback)'} hint={zh ? '开启后生成调用内置 mnemon CLI 的包装脚本，供高级空间管理使用' : 'Generates a wrapper command around the bundled mnemon CLI when enabled'} checked={cliFallback.value} disabled={disabled} onChange={cliFallback.set} />
    <StagedTextFields t={t} disabled={disabled}
      fields={[
        { key: 'cliPath', id: 'mnemon-cli-path', label: zh ? '自定义 mnemon CLI 路径（留空自动解析内置）' : 'Custom mnemon CLI path (empty = bundled)', value: value?.cliPath ?? '' },
        { key: 'commandPath', id: 'mnemon-cli-fallback-path', label: zh ? '包装脚本保存路径（留空自动放在数据目录下）' : 'Wrapper script path (empty = under dataDir)', value: value?.cliFallback?.commandPath ?? '' },
      ]}
      onSave={values => scope.mutate([
        { op: 'set', path: ['cliPath'], value: values.cliPath ?? '' },
        { op: 'set', path: ['cliFallback'], value: { enabled: value?.cliFallback?.enabled !== false, commandPath: values.commandPath ?? '' } },
      ])} />
    <StagedTextFields t={t} disabled={disabled}
      fields={[
        { key: 'lowScoreThreshold', id: 'mnemon-rq-low', label: zh ? '召回低分阈值（recallQuality.lowScoreThreshold）' : 'Recall low score threshold', value: String(rq?.lowScoreThreshold ?? 0.3), type: 'number' },
        { key: 'highScoreThreshold', id: 'mnemon-rq-high', label: zh ? '召回高分阈值（recallQuality.highScoreThreshold）' : 'Recall high score threshold', value: String(rq?.highScoreThreshold ?? 0.6), type: 'number' },
        { key: 'maxRankedResults', id: 'mnemon-rq-max', label: zh ? '排序结果上限（recallQuality.maxRankedResults）' : 'Max ranked results', value: String(rq?.maxRankedResults ?? 20), type: 'number' },
      ]}
      onSave={values => scope.mutate([{ op: 'set', path: ['recallQuality'], value: {
        policy: rq?.policy ?? 'default', lowScoreThreshold: num(values.lowScoreThreshold ?? '', 0.3), highScoreThreshold: num(values.highScoreThreshold ?? '', 0.6),
        candidateMultiplier: rq?.candidateMultiplier ?? 2, maxMediumResults: rq?.maxMediumResults ?? 10,
        maxRankedResults: num(values.maxRankedResults ?? '', 20), maxUnknownResults: rq?.maxUnknownResults ?? 10,
      } }])} />
    <StagedTextFields t={t} disabled={disabled}
      fields={[
        { key: 'memoryLimitBytes', id: 'mnemon-cap-memory', label: zh ? 'MEMORY.md 容量预算（字节）' : 'MEMORY.md byte budget', value: String(rt?.memoryLimitBytes ?? 65536), type: 'number' },
        { key: 'userLimitBytes', id: 'mnemon-cap-user', label: zh ? 'USER.md 容量预算（字节）' : 'USER.md byte budget', value: String(rt?.userLimitBytes ?? 32768), type: 'number' },
      ]}
      onSave={values => scope.mutate([{ op: 'set', path: ['runtimeMemory'], value: {
        memoryLimitBytes: num(values.memoryLimitBytes ?? '', 65536), userLimitBytes: num(values.userLimitBytes ?? '', 32768), maintenanceMaxTokens: rt?.maintenanceMaxTokens ?? 4096,
      } }])} />
    <div className={css.rows} data-task-agent-model="advanced">
      <TaskAgentModelRows mode={taskAgent.choosing ? 'fixed' : taskAgent.route.mode} route={taskAgent.route} settled={taskAgent.settled} choosing={taskAgent.choosing}
        catalog={taskAgent.catalog.value} state={taskAgent.catalog.state} error={taskAgent.catalog.error} retry={taskAgent.retry}
        disabled={disabled} onMode={taskAgent.setMode} onRoute={taskAgent.setRoute} t={t} />
    </div>
    <WriteFailure error={confirmWrites.failed ?? cliFallback.failed ?? taskAgent.failed} t={t} />
  </>
}

function WorkflowCustomFields(props: { scope: ClientSettingsScope<Config>; value: Config | undefined; disabled: boolean; t: MnemonTranslate; zh: boolean }): JSX.Element {
  const { scope, value, disabled, t, zh } = props
  const shortIds = useLive(value?.shortIds?.enabled === true, async next => {
    await scope.mutate([{ op: 'set', path: ['shortIds'], value: { prefix: 'Z', digits: 3, ...value?.shortIds, enabled: next } }])
  })
  const indexSync = useLive(value?.indexSync?.enabled === true, async next => {
    await scope.mutate([{ op: 'set', path: ['indexSync'], value: { ...value?.indexSync, enabled: next } as never }])
  })
  const skillGate = useLive(value?.skillGate?.enabled === true, async next => {
    await scope.mutate([{ op: 'set', path: ['skillGate'], value: { instruction: '', ...value?.skillGate, enabled: next } }])
  })
  const debounceMs = value?.indexSync?.debounceMs ?? 60_000
  return <>
    <ToggleRow id="mnemon-short-ids" label={zh ? 'Z 短编号（shortIds）' : 'Z short IDs (shortIds)'} hint={zh ? '默认关闭：开启后只为 default 空间分配短号，非 default 空间不分配' : 'Off by default: assigns short IDs only in the default space'} checked={shortIds.value} disabled={disabled} onChange={shortIds.set} />
    <ToggleRow id="mnemon-index-sync" label={zh ? '冷库索引同步（indexSync）' : 'Cold index sync (indexSync)'} hint={zh ? `默认 1 分钟防抖（60000 ms），当前防抖 ${debounceMs} ms` : `Default debounce 1 minute (60000 ms); current ${debounceMs} ms`} checked={indexSync.value} disabled={disabled} onChange={indexSync.set} />
    <StagedTextFields t={t} disabled={disabled}
      fields={[
        { key: 'targetPath', id: 'mnemon-index-target', label: zh ? '索引输出文件路径（targetPath）' : 'Index target path', value: value?.indexSync?.targetPath ?? '' },
        { key: 'debounceMs', id: 'mnemon-index-debounce', label: zh ? '防抖毫秒数（默认 60000 = 1 分钟）' : 'Debounce ms (default 60000 = 1 min)', value: String(debounceMs), type: 'number' },
      ]}
      onSave={values => scope.mutate([{ op: 'set', path: ['indexSync'], value: {
        ...value?.indexSync, enabled: value?.indexSync?.enabled === true, targetPath: values.targetPath ?? '', debounceMs: Math.max(0, Math.round(Number(values.debounceMs ?? '') || 60000)),
      } as never }])} />
    <ToggleRow id="mnemon-skill-gate" label={zh ? '写前读技能闸门（skillGate）' : 'Skill gate before writes (skillGate)'} hint={zh ? '开启后写入记忆前须先读指定技能规则' : 'Require reading configured skill rules before memory writes'} checked={skillGate.value} disabled={disabled} onChange={skillGate.set} />
    <WriteFailure error={shortIds.failed ?? indexSync.failed ?? skillGate.failed} t={t} />
  </>
}

/** How the page reaches the settings components contribute to their own pages. */
export interface ComponentSettingsSource {
  /** Whether a component registered settings, by package name. */
  has(packageName: string): boolean
  /** Render them for one component's page. */
  render(entry: MemoryPluginEntryView, page: { enabled: boolean; label: string; writable: boolean; language: string; sessionId?: string; workspace?: { id: string; label?: string } }): ReactNode
}

export interface MnemonSettingsCardProps {
  scope: ClientSettingsScope<Config>
  /** Separate live namespace; without it the interaction toggles use `scope`. */
  interactionScope?: ClientSettingsScope<InteractionConfig>
  /** Loopback RPC used for whole-directory ZIP backup and restore. */
  connection?: ClientConnectionHandle
  directoryPicker?: MnemonDirectoryPicker
  sessionId?: string
  workspaceId?: string
  workspaceLabel?: string
  t?: MnemonTranslate
  /** Active DSH locale id for installed Strategies that bring their own text. */
  language?: string
  /**
   * Moves when a component is switched through DSH's plugin manager, for example on the Plugins page below.
   * This page moves it too after a sync, a merge, an import or an applied plan, so the memory views read memory again.
   */
  componentChanges?: Pick<MnemonChangeSignal, 'subscribe' | 'getSnapshot' | 'bump'>
  /** The settings components contribute to their pages; without it a page shows what their declarations give. */
  componentSettings?: ComponentSettingsSource
  /** Show one component's page alone, by its package name, as DSH's row page for that component. */
  component?: string
  /** What DSH's component list below this configuration shows, as the page reports it. */
  componentList?: Pick<MnemonComponentListSeat, 'subscribe' | 'getSnapshot'>
}

const NO_CHANGE_SIGNAL: Pick<MnemonChangeSignal, 'subscribe' | 'getSnapshot' | 'bump'> = { subscribe: () => () => {}, getSnapshot: () => 0, bump: () => {} }
const NO_COMPONENT_LIST: Pick<MnemonComponentListSeat, 'subscribe' | 'getSnapshot'> = { subscribe: () => () => {}, getSnapshot: () => undefined }

/**
 * The dsh-tingfeng configuration, shown on its bundle page under DSH Plugins:
 * the memory composition, then only what belongs to no component — where
 * memory lives and how the interface shows it. Each component's own settings
 * live on its page, which a component's name opens anywhere on this page.
 *
 * Switches and selectors apply when they change, as the composition's do.
 * Typed values wait for their group's Apply; the storage location waits too,
 * because it moves where every component reads and writes.
 */
export function MnemonSettingsCard({ scope, interactionScope: suppliedInteractionScope, connection, directoryPicker, sessionId, workspaceId, workspaceLabel, t = translateZh, language = 'zh', componentChanges = NO_CHANGE_SIGNAL, componentSettings, component, componentList = NO_COMPONENT_LIST }: MnemonSettingsCardProps): JSX.Element | null {
  const interactionScope = suppliedInteractionScope ?? scope as unknown as ClientSettingsScope<InteractionConfig>
  const coreSnapshot = useScope(scope)
  const interactionSnapshot = useScope(interactionScope)
  const [targetRevision, setTargetRevision] = useState(0)
  // Settings tabs: switching keeps every panel mounted so typed drafts and failed-save markers survive.
  const [settingsTab, setSettingsTab] = useState<'composition' | 'storage' | 'general'>('composition')
  // A component switched below this configuration, on DSH's own list, changes the composition.
  const componentRevision = useSyncExternalStore(componentChanges.subscribe, componentChanges.getSnapshot, componentChanges.getSnapshot)
  // DSH 0.2.0 and earlier list the Starter's grouping row below, always off; DSH 0.2.1 lists only the components.
  const groupRowListed = useSyncExternalStore(componentList.subscribe, componentList.getSnapshot, componentList.getSnapshot) === true
  // Every term only grows, so the sum changes whenever any one does. The
  // settings revision covers saves to the same Host entry from another page
  // or window, which the View revision includes.
  const dataRevision = targetRevision + componentRevision + (coreSnapshot.revision ?? 0)
  const viewClient = useMemo(() => connection === undefined ? undefined : new MnemonClient(connection, sessionId, workspaceId), [connection, sessionId, workspaceId])
  const view = useViewStore(viewClient, dataRevision)
  const pages = usePageTrail()
  // A page elsewhere asked for one component's settings, such as 技能管理's gear: open its page here.
  const entries = view.state.dashboard?.entries
  const openPage = pages.open
  useEffect(() => {
    if (entries === undefined || component !== undefined) return
    const take = (): void => {
      const requested = takeComponentPage()
      const entry = requested === undefined ? undefined : entries.find(candidate => candidate.packageName === requested)
      if (entry !== undefined) openPage(entry.entryId, 'configuration')
    }
    take()
    return subscribeComponentPage(take)
  }, [entries, component, openPage])
  // A layer an earlier configuration turned off comes back on through its saved switch.
  const layerSettings = useMemo<LayerSettings>(() => ({
    set: async (layerId, enabled) => {
      await scope.mutate([{ op: 'set', path: ['memoryTopology', 'layers', layerId, 'enabled'], value: enabled }])
      setTargetRevision(revision => revision + 1)
    },
  }), [scope])
  // Every change says what it did where the user is looking, and points at the rows it touched.
  const root = useRef<HTMLElement | null>(null)
  const feedbackToast = useViewFeedback(view, root, t, language)
  const [memorySystem, setMemorySystem] = useState<MemoryCompositionStatus | null>(null)
  const [memorySystemState, setMemorySystemState] = useState<'unavailable' | 'loading' | 'ready' | 'error'>(connection === undefined ? 'unavailable' : 'loading')
  const topologyRequest = useRef(0)
  const { target } = usePackTarget(connection, sessionId, workspaceId, dataRevision)

  useEffect(() => {
    if (connection === undefined) {
      topologyRequest.current += 1
      setMemorySystem(null)
      setMemorySystemState('unavailable')
      return
    }
    const request = topologyRequest.current + 1
    topologyRequest.current = request
    setMemorySystemState('loading')
    void new MnemonClient(connection, sessionId, workspaceId).memorySystem().then(descriptor => {
      if (topologyRequest.current !== request) return
      setMemorySystem(descriptor)
      setMemorySystemState('ready')
    }, () => {
      if (topologyRequest.current !== request) return
      setMemorySystem(null)
      setMemorySystemState('error')
    })
    return () => { topologyRequest.current += 1 }
  }, [connection, sessionId, workspaceId, dataRevision])

  const coreUser = useMemo(() => isRecord(coreSnapshot.user) ? coreSnapshot.user : {}, [coreSnapshot.user])
  const loading = coreSnapshot.status === 'loading' || interactionSnapshot.status === 'loading'
  // A successful writable settings snapshot is the Host's authoritative
  // capability grant. DSH authenticates the complete Host API, so transport
  // locality is not a capability signal.
  const writable = coreSnapshot.writable && interactionSnapshot.writable
  const display = useLive(normalizeDisplayMode(coreSnapshot.value?.displayMode), async value => { await scope.mutate([{ op: 'set', path: ['displayMode'], value }]) })
  // Native write confirmation lives in the main `mnemon` settings, so a toggle
  // reaches the Host's approval gate live without a restart.
  const confirmWrites = useLive(coreSnapshot.value?.confirmMemoryWrites === true, async value => { await scope.mutate([{ op: 'set', path: ['confirmMemoryWrites'], value }]) })
  const turnBar = useLive(interactionSnapshot.value?.turnBar !== false, async value => { await interactionScope.mutate([{ op: 'set', path: ['turnBar'], value }]) })
  const saveAction = useLive(interactionSnapshot.value?.saveAction !== false, async value => { await interactionScope.mutate([{ op: 'set', path: ['saveAction'], value }]) })

  // The page's composition opens each component's page; what the component contributed renders there.
  const settingsRenderer = useMemo<ComponentSettingsRenderer | undefined>(() => componentSettings === undefined ? undefined : {
    has: packageName => componentSettings.has(packageName),
    render: (entry, writableNow) => componentSettings.render(entry, {
      enabled: entry.enabled, label: componentCopy(entry, language).label, writable: writableNow, language,
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(workspaceId === undefined ? {} : { workspace: { id: workspaceId, ...(workspaceLabel === undefined ? {} : { label: workspaceLabel }) } }),
    }),
  }, [componentSettings, language, sessionId, workspaceId, workspaceLabel])

  if (coreSnapshot.status === 'unavailable' && interactionSnapshot.status === 'unavailable') {
    return <section className={css.page} aria-label={t('config.aria')}>
      <p className={css.error} role="alert">{t('config.unavailable')}</p>
      <p><button type="button" onClick={() => { void (scope as unknown as { refresh?: () => Promise<void> }).refresh?.(); void (interactionScope as unknown as { refresh?: () => Promise<void> }).refresh?.() }}>{language.startsWith('zh') ? '重试读取设置' : 'Retry reading settings'}</button></p>
    </section>
  }
  const partialUnavailable = coreSnapshot.status === 'unavailable' || interactionSnapshot.status === 'unavailable'

  const coreDisabled = loading || !coreSnapshot.writable
  const readOnlyNotice = connection !== undefined && isRemoteConnection(connection) ? t('config.remoteReadOnly') : t('config.readOnly')
  const interactionDisabled = loading || !interactionSnapshot.writable
  // DSH's row page for one component shows that component's page alone.
  if (component !== undefined) {
    return <section ref={root} className={css.page} aria-label={t('config.aria')} aria-busy={loading}>
      {!writable && !loading && <p className={css.readOnlyNotice}>{readOnlyNotice}</p>}
      <CompositionBoard view={view} system={memorySystem} systemPending={memorySystemState === 'loading'} layers={layerSettings} readOnly={!coreSnapshot.writable} language={language} t={t}
        pages={pages} page={component} {...(settingsRenderer === undefined ? {} : { componentSettings: settingsRenderer })} />
      {feedbackToast}
    </section>
  }
  // The DSH Plugins page draws the plugin's title and description above this
  // section. Composition comes first, then where memory lives, then how the
  // in-conversation surfaces behave.
  return (
    <section ref={root} className={css.page} aria-label={t('config.aria')} aria-busy={loading} data-settings-tab={settingsTab}>
      {!writable && !loading && <p className={css.readOnlyNotice}>{readOnlyNotice}</p>}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{language.startsWith('zh') ? '这里管理 dsh-tingfeng 记忆插件：先看记忆由哪些组件和策略组合（组合），再到数据存在哪里（存储），以及聊天界面上的通用开关（通用）。点一下开关就立即保存；带输入框的数值需要点该组的“应用”。' : 'Configure dsh-tingfeng memory: how components and strategies compose, where data lives, and the general conversation switches. Toggles save at once; typed values wait for their group\'s Apply.'} <a href="https://github.com/tingfeng-droid/dsh-tingfeng#readme" target="_blank" rel="noreferrer" style={{ marginLeft: 6 }}>{language.startsWith('zh') ? '查看文档' : 'Documentation'}</a></p>
        <div role="tablist" aria-label={language.startsWith('zh') ? '设置分组' : 'Settings groups'} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, borderBottom: '1px solid var(--dsw-alias-border-subtle, rgba(127,127,127,.25))', paddingBottom: 6 }}>
          {([['composition', language.startsWith('zh') ? '组合' : 'Composition', display.failed !== undefined || confirmWrites.failed !== undefined || turnBar.failed !== undefined || saveAction.failed !== undefined], ['storage', language.startsWith('zh') ? '存储' : 'Storage', false], ['general', language.startsWith('zh') ? '通用' : 'General', false]] as const).map(([id, label, dirty]) => <button key={id} type="button" role="tab" aria-selected={settingsTab === id} data-settings-tab-button={id} onClick={() => { setSettingsTab(id); const panel = document.querySelector('[data-settings-panel="' + id + '"]'); if (panel !== null && typeof (panel as HTMLElement).scrollIntoView === 'function') { try { (panel as HTMLElement).scrollIntoView({ block: 'start', behavior: 'auto' }) } catch { /* jsdom */ } } }} style={{ padding: '6px 12px', borderRadius: 8, border: 0, cursor: 'pointer', fontWeight: settingsTab === id ? 600 : 400, background: settingsTab === id ? 'var(--dsw-alias-fill-subtle, rgba(127,127,127,.14))' : 'transparent' }}>{label}{dirty ? <span aria-label={language.startsWith('zh') ? '有未保存或保存失败的修改' : 'Unsaved or failed change'} title={language.startsWith('zh') ? '有未保存或保存失败的修改' : 'Unsaved or failed change'}> •</span> : null}</button>)}
        </div>
        {partialUnavailable && <p role="alert" style={{ margin: 0, color: '#8a5a08' }}>{language.startsWith('zh') ? '部分设置暂时读取失败，其余设置仍可使用。' : 'Part of the settings could not be read; the rest remain usable.'} <button type="button" onClick={() => { void (scope as unknown as { refresh?: () => Promise<void> }).refresh?.(); void (interactionScope as unknown as { refresh?: () => Promise<void> }).refresh?.() }}>{language.startsWith('zh') ? '重试' : 'Retry'}</button></p>}
      </header>
      {loading ? <p className={css.loading} role="status">{t('common.loading')}</p> : <>
        <section className={css.section} aria-label={language.startsWith('zh') ? '设置折叠分组' : 'Settings disclosure groups'} data-settings-groups="p1">
          <details open data-settings-group="common" style={{ marginBottom: 10 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{language.startsWith('zh') ? '常用' : 'Common'}</summary>
            <div className={css.rows}>
              <ToggleRow id="mnemon-write-enabled" label={language.startsWith('zh') ? '允许记忆写入（writeEnabled）' : 'Memory writes enabled (writeEnabled)'}
                hint={language.startsWith('zh') ? '关闭后拒绝一切写库操作' : 'Turn off to block all memory writes'}
                checked={coreSnapshot.value?.writeEnabled !== false} disabled={coreDisabled}
                onChange={value => { void scope.mutate([{ op: 'set', path: ['writeEnabled'], value }]) }} />
              <ToggleRow id="mnemon-embedding-enabled" label={language.startsWith('zh') ? '向量检索（embedding.enabled）' : 'Vector search (embedding.enabled)'}
                hint={language.startsWith('zh') ? '默认关闭；开启后才展开向量地址与模型字段' : 'Off by default; reveals endpoint and model fields when enabled'}
                checked={coreSnapshot.value?.embedding?.enabled === true} disabled={coreDisabled}
                onChange={enabled => { void scope.mutate([{ op: 'set', path: ['embedding'], value: { ...EMBEDDING_FALLBACK, ...coreSnapshot.value?.embedding, enabled } }]) }} />
              <WriteFailure error={display.failed} t={t} />
            </div>
            {coreSnapshot.value?.embedding?.enabled === true && <div data-embedding-fields="open">
              <EmbeddingAdvancedFields scope={scope} value={coreSnapshot.value} disabled={coreDisabled} t={t} />
            </div>}
            <div data-common-backup-entry="zip">
              <MnemonPackSection {...(connection === undefined ? {} : { connection })} {...(sessionId === undefined ? {} : { sessionId })} {...(workspaceId === undefined ? {} : { workspaceId })} target={target} t={t}
                onImported={() => { componentChanges.bump() }} />
            </div>
          </details>
          <details data-settings-group="advanced" style={{ marginBottom: 10 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{language.startsWith('zh') ? '高级' : 'Advanced'}</summary>
            <AdvancedWorkflowFields scope={scope} value={coreSnapshot.value} disabled={coreDisabled} connection={connection} sessionId={sessionId} workspaceId={workspaceId} t={t} zh={language.startsWith('zh')} />
          </details>
          <details data-settings-group="workflow" style={{ marginBottom: 10 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{language.startsWith('zh') ? '定制工作流（默认关闭的定制功能，开启后生效）' : 'Custom workflows (off by default; effective once enabled)'}</summary>
            <p className={css.panelNote}>{language.startsWith('zh') ? '默认关闭的定制功能，开启后生效。' : 'Custom features are off by default and take effect once enabled.'}</p>
            <WorkflowCustomFields scope={scope} value={coreSnapshot.value} disabled={coreDisabled} t={t} zh={language.startsWith('zh')} />
          </details>
        </section>
        <div data-settings-panel="composition" data-settings-active={settingsTab === 'composition'}>
          <CompositionBoard view={view} system={memorySystem} systemPending={memorySystemState === 'loading'} layers={layerSettings} readOnly={!coreSnapshot.writable} language={language} t={t}
            pages={pages} {...(settingsRenderer === undefined ? {} : { componentSettings: settingsRenderer })} />
        </div>
        <div data-settings-panel="storage" data-settings-active={settingsTab === 'storage'}>
          <MnemonStorageSection scope={scope} value={coreSnapshot.value} user={coreUser} disabled={coreDisabled} dashboard={view.state.dashboard} target={target}
            {...(directoryPicker === undefined ? {} : { directoryPicker })}
            {...(connection === undefined ? {} : { connection })} {...(sessionId === undefined ? {} : { sessionId })} {...(workspaceId === undefined ? {} : { workspaceId })}
            language={language} t={t} onOpen={entry => pages.open(entry.entryId, 'configuration')} onSaved={() => setTargetRevision(revision => revision + 1)}
            onDataChanged={componentChanges.bump} />
        </div>
        <div data-settings-panel="general" data-settings-active={settingsTab === 'general'}>
        <section className={css.section} aria-labelledby="mnemon-interface-heading">
          <div className={css.sectionHeading}><h2 id="mnemon-interface-heading">{t('config.interfaceTitle')}</h2></div>
          <div className={css.rows}>
            <SelectRow id="mnemon-display" label={t('config.displayTitle')} value={display.value} disabled={coreDisabled} onChange={display.set} options={[
              { value: 'sidebar', label: t('config.displaySidebar'), detail: t('config.displaySidebarHint') },
              { value: 'builtin', label: t('config.displayBuiltin'), detail: t('config.displayBuiltinHint') },
            ]} />
            <ToggleRow id="mnemon-interaction-turn-bar" label={t('config.interactionTurnBar')} hint={t('config.interactionTurnBarHint')} checked={turnBar.value} disabled={interactionDisabled} onChange={turnBar.set} />
            <ToggleRow id="mnemon-interaction-save-action" label={t('config.interactionSaveAction')} hint={t('config.interactionSaveActionHint')} checked={saveAction.value} disabled={interactionDisabled} onChange={saveAction.set} />
          </div>
          <WriteFailure error={display.failed ?? confirmWrites.failed ?? turnBar.failed ?? saveAction.failed} t={t} />
        </section>
        </div>

        {/* DSH draws the bundle's component list right below this configuration. */}
        {groupRowListed && <p className={css.componentListNote}>{t('config.componentListNote')}</p>}

        {feedbackToast}
      </>}
    </section>
  )
}

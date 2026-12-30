import { type ComponentProps, type JSX } from 'react'
import { RUNTIME_MEMORY_LIMIT_MAX_BYTES, RUNTIME_MEMORY_LIMITS } from 'dsh-tingfeng-source-runtime/contracts'
import type { ClientConnectionHandle, ClientSettingsScope, Config } from '../host/protocol.ts'
import { installMemoryComponentFallbackUI, installMemoryComponentUI, type MemoryComponentSettingsProps, type MemoryComponentUIContext } from './component-ui.tsx'
import type { MnemonTranslate } from './locales.ts'
import { MemorySpacesSettings } from './memory-spaces-client.ts'
import css from './MnemonSettingsCard.module.css'
import { SelectRow } from './settings-controls.tsx'
import { PanelActions, useLive, useScope, useStaged, WriteFailure } from './settings-panel.tsx'
import { TaskAgentModelRows, useTaskAgentModel } from './task-agent-model.tsx'

/** The packages whose own settings dsh-tingfeng supplies, through the same region an installed component uses. */
export const RUNTIME_PACKAGE = 'dsh-tingfeng-source-runtime'
export const MEMORY_SPACES_PACKAGE = 'dsh-tingfeng-source-memory-spaces'
export const THREE_TIER_PACKAGE = 'dsh-tingfeng-strategy-default-three-tier'

/** What a shipped component's settings read and write: dsh-tingfeng's own settings and Host connection. */
export interface ShippedSettingsServices {
  scope: ClientSettingsScope<Config>
  /** 技能管理's own group of settings. */
  connection?: ClientConnectionHandle
  t: MnemonTranslate
}

/**
 * Register the settings dsh-tingfeng keeps for its shipped components, the way
 * an installed component registers its own: Runtime Memory carries where its
 * user profile lives and its capacities, the Layered strategy the background tasks it drives.
 * Memory Spaces brings its Providers and embedding itself. Its settings show
 * here, as a fallback, whenever its own client registers none: while it is
 * off, while its client loads, if that client fails, and beside a Memory
 * Spaces of 0.5.21 or earlier.
 */
export function installShippedComponentSettings(ctx: MemoryComponentUIContext & { locale?: ComponentProps<typeof MemorySpacesSettings>['locale'] }, services: ShippedSettingsServices): () => void {
  const { locale } = ctx
  const disposers = [
    installMemoryComponentUI(ctx, { packageName: RUNTIME_PACKAGE, settings: page => <RuntimeSettings {...services} page={page} /> }),
    installMemoryComponentFallbackUI(ctx, { packageName: MEMORY_SPACES_PACKAGE, settings: page => <MemorySpacesSettings {...page} {...(locale === undefined ? {} : { locale })} /> }),
    installMemoryComponentUI(ctx, { packageName: THREE_TIER_PACKAGE, settings: page => <ThreeTierSettings {...services} page={page} /> }),
  ]
  return () => { for (const dispose of disposers.reverse()) dispose() }
}

// ---- Runtime Memory: user profile scope and file capacities ----

const RUNTIME_LIMITS = ['userLimitBytes', 'memoryLimitBytes'] as const
type RuntimeLimits = Record<typeof RUNTIME_LIMITS[number], string>

function runtimeLimitValue(text: string): number | undefined {
  if (text.trim() === '') return undefined
  const value = Number(text)
  return Number.isInteger(value) && value >= 1 && value <= RUNTIME_MEMORY_LIMIT_MAX_BYTES ? value : undefined
}

/** Runtime Memory's scope applies immediately; its byte limits wait for Apply. */
export function RuntimeSettings(props: ShippedSettingsServices & { page: MemoryComponentSettingsProps }): JSX.Element {
  const { scope, page, t } = props
  const snapshot = useScope(scope)
  const saved: 'storage' | 'global' = snapshot.value?.runtimeUserScope === 'global' ? 'global' : 'storage'
  const profile = useLive(saved, async value => { await scope.mutate([{ op: 'set', path: ['runtimeUserScope'], value }]) })
  const disabled = !page.writable || snapshot.status === 'loading' || !snapshot.writable
  const configured = snapshot.value?.runtimeMemory
  const savedLimits: RuntimeLimits = {
    userLimitBytes: String(configured?.userLimitBytes ?? RUNTIME_MEMORY_LIMITS.user),
    memoryLimitBytes: String(configured?.memoryLimitBytes ?? RUNTIME_MEMORY_LIMITS.memory),
  }
  const limits = useStaged(savedLimits, async draft => {
    const changed = RUNTIME_LIMITS.filter(key => runtimeLimitValue(draft[key]) !== runtimeLimitValue(savedLimits[key]))
    if (changed.length > 0) await scope.mutate([{ op: 'set', path: ['runtimeMemory'], value: {
      ...configured, ...Object.fromEntries(changed.map(key => [key, runtimeLimitValue(draft[key])!])),
    } }])
  })
  const invalid = RUNTIME_LIMITS.find(key => runtimeLimitValue(limits.draft[key]) === undefined)
  return <><section className={css.panelSection} aria-label={t('config.runtimeUserScopeTitle')}>
    <div className={css.rows}>
      <SelectRow id="mnemon-runtime-user-scope" label={t('config.runtimeUserScopeTitle')} value={profile.value} disabled={disabled} onChange={profile.set} options={[
        { value: 'storage', label: t('config.runtimeUserScopeStorage'), detail: t('config.runtimeUserScopeStorageHint') },
        { value: 'global', label: t('config.runtimeUserScopeGlobal'), detail: t('config.runtimeUserScopeGlobalHint') },
      ]} />
    </div>
    <WriteFailure error={profile.failed} t={t} />
  </section>
  <section className={css.panelSection} aria-labelledby="mnemon-runtime-limits">
    <div className={css.panelHeading}>
      <h3 id="mnemon-runtime-limits">{t('config.runtimeLimitsTitle')}</h3>
      <p id="mnemon-runtime-limits-hint">{t('config.runtimeLimitsHint', { user: RUNTIME_MEMORY_LIMITS.user / 1024, memory: RUNTIME_MEMORY_LIMITS.memory / 1024 })}</p>
    </div>
    <div className={css.fieldGrid}>
      {RUNTIME_LIMITS.map(key => <label key={key}>{t(`config.runtime.${key}`)}
        <input type="number" min="1" max={RUNTIME_MEMORY_LIMIT_MAX_BYTES} step="1" inputMode="numeric"
          value={limits.draft[key]} disabled={disabled || limits.saving} aria-describedby="mnemon-runtime-limits-hint"
          aria-invalid={runtimeLimitValue(limits.draft[key]) === undefined}
          onChange={event => limits.edit({ [key]: event.target.value })} />
      </label>)}
    </div>
    <PanelActions dirty={limits.dirty} saving={limits.saving} applied={limits.applied} failed={limits.failed} disabled={disabled} t={t}
      note={t('config.runtimeLimitsApply')}
      invalid={invalid === undefined ? null : t('config.runtimeLimitInvalid', { field: t(`config.runtime.${invalid}`), max: RUNTIME_MEMORY_LIMIT_MAX_BYTES })}
      onDiscard={limits.discard} onApply={() => { void limits.apply() }} />
  </section></>
}

// ---- Layered strategy: the background tasks it drives ----

export function ThreeTierSettings(props: ShippedSettingsServices & { page: MemoryComponentSettingsProps }): JSX.Element {
  const { scope, connection, page, t } = props
  const snapshot = useScope(scope)
  // 任务模型选择保留在高级配置；后台 idleReview 定时复盘已在 3.0 移除。
  const taskAgent = useTaskAgentModel({ scope, connection, sessionId: page.sessionId, workspaceId: page.workspace?.id })
  const disabled = !page.writable || snapshot.status === 'loading' || !snapshot.writable
  return <section className={css.panelSection} aria-labelledby="mnemon-three-tier-background">
    <div className={css.panelHeading}>
      <h3 id="mnemon-three-tier-background">{t('config.backgroundTitle')}</h3>
      <p>{t('config.backgroundDescription')}</p>
      {taskAgent.catalog.state === 'loading' && <span className={css.miniSpinner} aria-hidden="true" />}
    </div>
    <p className={css.panelNote}>{t('config.strategyWorkflowNote')}</p>
    {!page.component.enabled && <p className={css.panelNote}>{t('threeTier.offNote')}</p>}
    <div className={css.rows}>
      <TaskAgentModelRows mode={taskAgent.choosing ? 'fixed' : taskAgent.route.mode} route={taskAgent.route} settled={taskAgent.settled} choosing={taskAgent.choosing}
        catalog={taskAgent.catalog.value} state={taskAgent.catalog.state} error={taskAgent.catalog.error} retry={taskAgent.retry}
        disabled={disabled} onMode={taskAgent.setMode} onRoute={taskAgent.setRoute} t={t} />
    </div>
    <WriteFailure error={taskAgent.failed} t={t} />
  </section>
}

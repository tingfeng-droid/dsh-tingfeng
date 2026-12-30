import { useEffect, useRef, useState, type JSX } from 'react'
import { Button, PathLabel } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MNEMON_PACK_COMPONENTS, type ClientConnectionHandle, type ClientSettingsScope, type Config, type SettingsOperation } from '../host/protocol.ts'
import type { MemoryPluginEntryView, MemoryViewDashboard } from '../host/view-protocol.ts'
import { componentCopy } from './component-copy.ts'
import { ComponentChips } from './CompositionBoard.tsx'
import { GlobalLocationSetting } from './GlobalLocationSetting.tsx'
import type { MnemonTranslate } from './locales.ts'
import css from './MnemonSettingsCard.module.css'
import type { PackTarget } from './MnemonPackSection.tsx'
import { MnemonReviewSection } from './MnemonReviewSection.tsx'
import { SettingRow } from './settings-controls.tsx'
import { PanelActions, useStaged } from './settings-panel.tsx'
import type { MnemonDirectoryPicker } from './picker.ts'

/** Whether a directory is Mnemon's global default or a user-chosen custom directory. */
type LocationChoice = 'default' | 'custom'

interface StorageDraft {
  location: LocationChoice
  dataDir: string
}

function storageDraft(value: Config | undefined): StorageDraft {
  const dataDir = value?.dataDir?.trim() ?? ''
  return { location: dataDir === '' ? 'default' : 'custom', dataDir }
}

function storageMissing(draft: StorageDraft): boolean {
  return draft.location === 'custom' && draft.dataDir.trim() === ''
}

function storageProblem(t: MnemonTranslate, draft: StorageDraft): string | null {
  if (draft.location === 'default') return null
  const directory = draft.dataDir.trim()
  if (directory === '') return null
  const posixAbsolute = directory.startsWith('/')
  const homeRelative = directory === '~' || directory.startsWith('~/')
  const windowsDriveAbsolute = /^[a-zA-Z]:[\\/]/.test(directory)
  const windowsUncAbsolute = /^\\\\[^\\/]+[\\/][^\\/]+/.test(directory)
  if (directory.includes('\0') || (!posixAbsolute && !homeRelative && !windowsDriveAbsolute && !windowsUncAbsolute)) return t('config.customAbsolute')
  return null
}

function Path(props: { value: string; label?: string }): JSX.Element {
  return <span className={css.location}>{props.label !== undefined && <span>{props.label}</span>}<PathLabel path={props.value} /></span>
}

export interface MnemonStorageSectionProps {
  scope: ClientSettingsScope<Config>
  value: Config | undefined
  user: Record<string, unknown>
  disabled: boolean
  dashboard: MemoryViewDashboard | null
  target: PackTarget | null
  connection?: ClientConnectionHandle
  directoryPicker?: MnemonDirectoryPicker
  sessionId?: string
  workspaceId?: string
  language: string
  t: MnemonTranslate
  onOpen: (entry: MemoryPluginEntryView) => void
  onSaved: () => void
  onDataChanged?: () => void
}

/** Global storage directory plus workspace participation opt-out. Backup ZIP lives in Common settings. */
export function MnemonStorageSection(props: MnemonStorageSectionProps): JSX.Element {
  const { t } = props
  const value = props.value ?? {}
  const saved = storageDraft(value)
  const storage = useStaged(saved, async draft => {
    const operations: SettingsOperation[] = []
    const directory = draft.location === 'custom' ? draft.dataDir.trim() : ''
    if (directory !== saved.dataDir.trim()) {
      operations.push(directory === '' ? { op: 'unset', path: ['dataDir'] } : { op: 'set', path: ['dataDir'], value: directory })
    }
    if (operations.length === 0) return
    await props.scope.mutate(operations)
    props.onSaved()
  })
  const { draft } = storage
  const problem = storageProblem(t, draft)
  const canPick = props.target?.nativeDirectoryPicker === true && props.directoryPicker?.available() === true
  const [picking, setPicking] = useState(false)
  const [pickerFailed, setPickerFailed] = useState(false)
  const pendingPick = useRef<{ active: boolean } | undefined>(undefined)
  const savedKey = JSON.stringify(saved)
  const statuses = props.dashboard?.workspaces ?? []
  const exclusions = useStaged({ paths: (value.excludedWorkspaces ?? []).join('\n') }, async draft => {
    const paths = [...new Set(draft.paths.split(/\r?\n/u).map(path => path.trim()).filter(Boolean))]
    await props.scope.mutate([{ op: 'set', path: ['excludedWorkspaces'], value: paths }])
    props.onSaved()
  })
  const excludedPaths = (exclusions.draft.paths ?? '').split(/\r?\n/u).map(path => path.trim()).filter(Boolean)
  useEffect(() => {
    setPickerFailed(false)
    return () => { if (pendingPick.current !== undefined) pendingPick.current.active = false }
  }, [draft, savedKey, props.scope, props.disabled, props.sessionId, props.workspaceId, props.directoryPicker, canPick, storage.saving])
  useEffect(() => () => { pendingPick.current = undefined }, [])
  const pickDirectory = async (): Promise<void> => {
    if (!canPick || props.disabled || storage.saving || pendingPick.current !== undefined) return
    const request = { active: true }
    pendingPick.current = request
    setPicking(true)
    setPickerFailed(false)
    try {
      const directory = await props.directoryPicker!.pick()
      if (pendingPick.current === request && request.active && directory !== null) storage.edit({ dataDir: directory })
    } catch {
      if (pendingPick.current === request && request.active) setPickerFailed(true)
    } finally {
      if (pendingPick.current === request) { pendingPick.current = undefined; setPicking(false) }
    }
  }
  const focusDirectory = useRef(false)
  const chooseLocation = (location: LocationChoice): void => {
    focusDirectory.current = location === 'custom'
    storage.edit({ location, dataDir: saved.dataDir })
  }
  const order = (entry: MemoryPluginEntryView): number => (MNEMON_PACK_COMPONENTS as readonly string[]).indexOf(entry.typeId ?? '')
  const users = (props.dashboard?.entries ?? []).filter(entry => entry.roles.includes('source') && order(entry) >= 0).sort((left, right) => order(left) - order(right))
  const current = storage.dirty ? undefined : props.target?.root
  const defaultRoot = props.target?.defaultRoot ?? (draft.location === 'default' ? current : undefined)
  const directoryHint = draft.location === 'default' && defaultRoot !== undefined ? <Path value={defaultRoot} /> : ''
  const directoryInput = <input id="mnemon-data-directory" className={css.directoryInput} type="text" value={draft.dataDir}
    aria-label={t('config.dataDirectory')} aria-invalid={problem !== null}
    placeholder={t('storage.directoryExample')}
    disabled={props.disabled} autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
    ref={element => { if (element !== null && focusDirectory.current) { focusDirectory.current = false; element.focus() } }}
    onChange={event => storage.edit({ dataDir: event.target.value })} />
  return <section className={css.section} aria-labelledby="mnemon-storage-heading">
    <div className={css.sectionHeading}>
      <h2 id="mnemon-storage-heading">{t('config.storageTitle')}</h2>
      <ComponentChips label={t('storage.usedBy')} chips={users.map(entry => {
        const name = componentCopy(entry, props.language).label
        return { key: entry.entryId, name, on: entry.enabled, title: t('storage.usedByTitle', { component: name }), open: () => props.onOpen(entry) }
      })} />
    </div>
    <div className={css.rows}>
      <GlobalLocationSetting name="mnemon-data-location" className={css.locationRow} ariaLabel={t('config.dataDirectory')}
        label={t('config.dataDirectory')} hint={directoryHint} defaultLabel={t('storage.default')} customLabel={t('config.custom')}
        custom={draft.location === 'custom'} workspace={false} disabled={props.disabled}
        onChange={custom => chooseLocation(custom ? 'custom' : 'default')}>
        {draft.location !== 'custom' ? null : canPick ? <div className={css.directoryPickerRow}>
          {directoryInput}
          <Button variant="outline" size="sm" disabled={props.disabled || storage.saving || picking} aria-busy={picking || undefined}
            onClick={() => { void pickDirectory() }}>{t('storage.chooseDirectory')}</Button>
        </div> : directoryInput}
        {pickerFailed && <p className={css.panelError} role="alert">{t('storage.pickFailed')}</p>}
      </GlobalLocationSetting>
      <PanelActions dirty={storage.dirty} saving={storage.saving} invalid={problem} failed={storage.failed} applied={storage.applied} disabled={props.disabled || storageMissing(draft)}
        note={t('storage.moveNote')} t={t} onDiscard={storage.discard} onApply={() => { void storage.apply() }} />
      <SettingRow title={t('config.excludedWorkspacesTitle')} hint={t('config.excludedWorkspacesHint')}>
        <textarea id="mnemon-excluded-workspaces" className={css.directoryInput} rows={3} value={exclusions.draft.paths} disabled={props.disabled}
          aria-label={t('config.excludedWorkspacesTitle')} placeholder={t('config.excludedWorkspacesPlaceholder')} spellCheck={false} autoComplete="off"
          onChange={event => exclusions.edit({ paths: event.target.value })} />
        {statuses.length === 0 ? null : <ul className={css.workspaceExclusionList}>
          {statuses.map(workspace => {
            const excluded = workspace.participation.excluded || (workspace.directory !== undefined && excludedPaths.includes(workspace.directory))
            return <li key={workspace.id} data-workspace={workspace.id} data-excluded={excluded || undefined}>
              <strong>{workspace.id}</strong>{workspace.directory === undefined ? null : <Path value={workspace.directory} />}
              <span>{t(excluded ? 'config.workspaceExcluded' : workspace.participation.reason === 'workspace-unavailable' ? 'config.workspaceUnavailable' : 'config.workspaceIncluded')}</span>
            </li>
          })}
        </ul>}
      </SettingRow>
      <PanelActions dirty={exclusions.dirty} saving={exclusions.saving} invalid={null} failed={exclusions.failed} applied={exclusions.applied} disabled={props.disabled || exclusions.saving}
        note={t('config.excludedWorkspacesNote')} t={t} onDiscard={exclusions.discard} onApply={() => { void exclusions.apply() }} />
      <MnemonReviewSection {...(props.connection === undefined ? {} : { connection: props.connection })} {...(props.sessionId === undefined ? {} : { sessionId: props.sessionId })}
        {...(props.workspaceId === undefined ? {} : { workspaceId: props.workspaceId })} disabled={props.disabled}
        {...(props.onDataChanged === undefined ? {} : { onApplied: props.onDataChanged })} t={t} />
    </div>
  </section>
}

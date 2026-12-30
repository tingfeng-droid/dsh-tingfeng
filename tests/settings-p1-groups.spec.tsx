// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MnemonSettingsCard } from '../src/client/MnemonSettingsCard.tsx'
import { Config, resolveConfig } from '../src/host/config.ts'
import { translateEn } from '../src/client/locales.ts'
import type { ClientSettingsScope } from '../src/host/dsh.ts'
import type { Config as ConfigType } from '../src/host/config.ts'
import type { SettingsOperation } from '../src/host/protocol.ts'
import { settingsScope } from './helpers/settings-scope.ts'

afterEach(cleanup)

function fixture(initial: Partial<ConfigType> = {}) {
  const mutate = vi.fn(async (_ops: SettingsOperation[]) => {})
  const scope: ClientSettingsScope<ConfigType> = settingsScope({
    value: { ...initial } as ConfigType, status: 'ready', writable: true, mode: 'host', base: {}, user: {}, revision: 0,
  }, mutate)
  const view = render(<MnemonSettingsCard scope={scope} t={translateEn} language="en" />)
  return { ...view, mutate, scope }
}

describe('P1-6 three disclosure groups in settings', () => {
  it('renders common open and advanced/workflow collapsed with labels and workflow notice', () => {
    const { container } = fixture()
    const common = container.querySelector<HTMLDetailsElement>('details[data-settings-group="common"]')!
    const advanced = container.querySelector<HTMLDetailsElement>('details[data-settings-group="advanced"]')!
    const workflow = container.querySelector<HTMLDetailsElement>('details[data-settings-group="workflow"]')!
    expect(common).not.toBeNull()
    expect(advanced).not.toBeNull()
    expect(workflow).not.toBeNull()
    expect(common.open).toBe(true)
    expect(advanced.open).toBe(false)
    expect(workflow.open).toBe(false)
    expect(workflow.querySelector('summary')?.textContent).toContain('off by default')
    expect(workflow.textContent).toContain('Custom features are off by default and take effect once enabled.')
    expect(workflow.textContent).toContain('60000')
  })

  it('places writeEnabled, embedding and ZIP backup entry in common and hides embedding fields until enabled', async () => {
    const { container, mutate } = fixture({ embedding: { enabled: false, endpoint: 'http://example.test/embed', model: 'emb-model', apiKey: '', protocol: 'openai' } as never })
    expect(container.querySelectorAll('[data-common-backup-entry="zip"]')).toHaveLength(1)
    expect(container.querySelector('[data-embedding-fields]')).toBeNull()
    const embSwitch = within(document.getElementById('mnemon-embedding-enabled')!).getByRole('switch')
    expect(embSwitch.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(embSwitch)
    await waitFor(() => expect(mutate).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ op: 'set', path: ['embedding'] }),
    ])))
    // Embedding object write merges whole config (preserves endpoint/model) rather than bare boolean.
    const embCall = mutate.mock.calls.find(call => call[0]?.[0]?.path?.[0] === 'embedding')
    expect(embCall?.[0]).toEqual([{ op: 'set', path: ['embedding'], value: expect.objectContaining({ enabled: true, endpoint: 'http://example.test/embed', model: 'emb-model' }) }])

    const writeSwitch = within(document.getElementById('mnemon-write-enabled')!).getByRole('switch')
    expect(writeSwitch.getAttribute('aria-checked')).toBe('true')
  })

  it('reveals endpoint and model inputs when embedding is enabled and keeps confirmMemoryWrites only once in advanced', () => {
    const { container } = fixture({ embedding: { enabled: true, endpoint: 'http://example.test/embed', model: 'emb-model', apiKey: '', protocol: 'openai' } as never })
    expect(container.querySelector('[data-embedding-fields]')).not.toBeNull()
    expect((document.getElementById('mnemon-embedding-endpoint') as HTMLInputElement).value).toBe('http://example.test/embed')
    expect((document.getElementById('mnemon-embedding-model') as HTMLInputElement).value).toBe('emb-model')
    expect(container.querySelectorAll('#mnemon-confirm-writes')).toHaveLength(1)
    expect(container.querySelector('details[data-settings-group="advanced"] #mnemon-confirm-writes')).not.toBeNull()
  })

  it('keeps typed drafts in advanced/workflow inputs across collapse toggles and writes custom workflow objects merged', async () => {
    const { container, mutate } = fixture({ shortIds: { enabled: false, prefix: 'Z', digits: 4 }, indexSync: { enabled: false, targetPath: '', debounceMs: 60_000 } as never, skillGate: { enabled: false, instruction: 'read rules' } })
    const advanced = container.querySelector<HTMLDetailsElement>('details[data-settings-group="advanced"]')!
    const cliInput = document.getElementById('mnemon-cli-path') as HTMLInputElement
    fireEvent.change(cliInput, { target: { value: 'D:/tools/custom-mnemon.exe' } })
    advanced.open = false
    fireEvent(advanced, new Event('toggle'))
    expect(advanced.open).toBe(false)
    advanced.open = true
    fireEvent(advanced, new Event('toggle'))
    expect(advanced.open).toBe(true)
    expect((document.getElementById('mnemon-cli-path') as HTMLInputElement).value).toBe('D:/tools/custom-mnemon.exe')

    fireEvent.click(within(document.getElementById('mnemon-short-ids')!).getByRole('switch'))
    fireEvent.click(within(document.getElementById('mnemon-skill-gate')!).getByRole('switch'))
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2))
    expect(mutate.mock.calls[0]?.[0]).toEqual([{ op: 'set', path: ['shortIds'], value: { enabled: true, prefix: 'Z', digits: 4 } }])
    expect(mutate.mock.calls[1]?.[0]).toEqual([{ op: 'set', path: ['skillGate'], value: { enabled: true, instruction: 'read rules' } }])
  })

  it('resolves default settings to 3.0 values without undefined on bound fields', () => {
    const parsed = Config({} as never) as Record<string, any>
    const resolved = resolveConfig({}) as Record<string, any>
    for (const [key, expected] of Object.entries({
      writeEnabled: true, confirmMemoryWrites: false,
    } as Record<string, unknown>)) {
      expect(parsed[key]).toBe(expected)
      expect(resolved[key]).toBe(expected)
    }
    expect(parsed.embedding.enabled).toBe(false)
    expect(resolved.embedding.enabled).toBe(false)
    expect(parsed.shortIds.enabled).toBe(false)
    expect(resolved.shortIds.enabled).toBe(false)
    expect(parsed.skillGate.enabled).toBe(false)
    expect(resolved.skillGate.enabled).toBe(false)
    expect(parsed.indexSync.enabled).toBe(false)
    expect(parsed.indexSync.debounceMs).toBe(60_000)
    expect(resolved.indexSync.debounceMs).toBe(60_000)
    expect(parsed.cliFallback.enabled).toBe(true)
  })
})

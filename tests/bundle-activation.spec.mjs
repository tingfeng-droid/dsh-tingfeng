import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const run = promisify(execFile)
const fixture = fileURLToPath(new URL('./fixtures/bundle-activation.mjs', import.meta.url))
// The pinned development host by default; set the variable to check another installation.
const profile = process.env.MNEMON_BUNDLE_TEST_PROFILE ?? fileURLToPath(new URL('..', import.meta.url))
// A DSH host never inherits the NODE_PATH that `pnpm exec` sets. DSH 0.2
// routes plugin packages through Node's search paths, NODE_PATH included, so
// that path would reach this workspace's real plugins instead of the fixture's.
const env = { ...process.env, NODE_PATH: undefined }
/**
 * Each fixture run composes a real DSH and, for the `--isolated` variants,
 * computes a complete runtime resolution over the installation — which on DSH
 * 0.3.0 scans more packages than 0.2.x did. Measured on this machine: 21 s at
 * 0.2.1-rc.5 and 28 s at 0.3.0-rc.1 for the isolated case. Under a full parallel suite on a
 * loaded machine the cold start has been seen to pass 60 s, so the cap matches the 120 s test
 * budget. The cap only bounds a hang; it is not a performance assertion.
 */
const FIXTURE_TIMEOUT_MS = 120_000

describe('published Starter activation contracts', () => {
  it('saves settings after removing a duplicate manual bundle insertion (#470)', async () => {
    const { stdout } = await run(process.execPath, ['--expose-internals', fixture, profile, 'settings'], { env, timeout: FIXTURE_TIMEOUT_MS })
    expect(stdout).toContain('Config editor saved and reloaded Skills evolution with unique bundle/core IDs (#470).')
  }, 120_000)

  it('activates isolated transitive components after a cold start without the bundle selected', async () => {
    const { stdout } = await run(process.execPath, ['--expose-internals', fixture, profile, 'manager', '--isolated'], { env, timeout: FIXTURE_TIMEOUT_MS })
    expect(stdout).toContain('"manager":true,"result":"passed"')
  }, 120_000)

  it('retains dependency routes of another bundle disabled since startup', async () => {
    const { stdout } = await run(process.execPath, ['--expose-internals', fixture, profile, 'manager', '--isolated', '--other-bundle'], { env, timeout: FIXTURE_TIMEOUT_MS })
    expect(stdout).toContain('"manager":true,"result":"passed"')
  }, 120_000)

  it('retains the legacy mnemon gate and independent component choices on the pinned DSH', async () => {
    const { stdout } = await run(process.execPath, ['--expose-internals', fixture], { env, timeout: FIXTURE_TIMEOUT_MS })
    expect(stdout).toContain('"result":"passed"')
  }, 120_000)

  it('persists real component and bundle toggles without bypassing the core gate', async () => {
    const { stdout } = await run(process.execPath, ['--expose-internals', fixture, profile, 'manager'], { env, timeout: FIXTURE_TIMEOUT_MS })
    expect(stdout).toContain('"manager":true,"result":"passed"')
  }, 120_000)
})

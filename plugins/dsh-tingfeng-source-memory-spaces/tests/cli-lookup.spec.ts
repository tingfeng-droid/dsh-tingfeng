import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { configuredWindowsBins, defaultBundledMnemonCommand, findMnemonCommand, isMnemonExecutable, isWindowsNvmShimExecutable, resolveMnemonInvocation } from '../src/native-cli.ts'
import { createRunner } from '../src/runner.ts'
import { resolveMemorySpacesConfig as resolveConfig } from '../src/config.ts'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
function root(): string { const dir = mkdtempSync(join(tmpdir(), 'tf-cli-lookup-')); roots.push(dir); return dir }

const WIN = 'win32' as NodeJS.Platform
/**
 * Compare simulated-Windows paths without depending on the host separator:
 * a win32 lookup returns backslashes on Windows and host-spelled paths when
 * the lookup is simulated on another platform.
 */
const samePath = (path: string): string => path.replaceAll('\\', '/').toLowerCase()
/** Every path that "exists" for the lookup is listed here; no real Windows environment is modified. */
function windowsFixture(present: string[], extraEnv: Record<string, string | undefined> = {}) {
  const home = root()
  const env: NodeJS.ProcessEnv = { PATH: '', USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local'), APPDATA: join(home, 'AppData', 'Roaming'), ...extraEnv }
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key]
  const exists = new Set(present.map(samePath))
  return {
    home, env,
    isExecutable: (path: string) => exists.has(samePath(path)),
  }
}

describe('Windows CLI lookup improvements (B8)', () => {
  it('keeps an explicit cliPath authoritative, even when missing', () => {
    const f = windowsFixture(['C:\\Custom\\mnemon.exe', 'C:\\Tools\\mnemon.exe'])
    expect(findMnemonCommand({ cliPath: 'C:\\Custom\\mnemon.exe' }, { platform: WIN, env: f.env, home: f.home, isExecutable: f.isExecutable })).toBe('C:\\Custom\\mnemon.exe')
    expect(findMnemonCommand({ cliPath: 'C:\\gone\\mnemon.exe' }, { platform: WIN, env: f.env, home: f.home, isExecutable: f.isExecutable })).toBe('C:\\gone\\mnemon.exe')
  })

  it('prefers a PATH match over configured global directories, and never picks a NVM v2 shim .exe', () => {
    const home = root()
    const nvmHome = 'C:\\Users\\u\\AppData\\Roaming\\nvm'
    const pathDir = 'C:\\PathTools'
    const f = windowsFixture([
      join(pathDir, 'mnemon.exe'), join(nvmHome, 'mnemon.exe'),
      'C:\\Users\\u\\AppData\\Local\\pnpm\\mnemon.exe',
    ], { PATH: `${nvmHome};${pathDir}`, NVM_HOME: nvmHome, PNPM_HOME: 'C:\\Users\\u\\AppData\\Local\\pnpm', USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local') })
    // PATH is probed in order; the NVM shim directory is skipped and the real PATH entry is chosen.
    expect(samePath(findMnemonCommand({}, { platform: WIN, env: f.env, home: f.home, isExecutable: f.isExecutable })!)).toBe(samePath(join(pathDir, 'mnemon.exe')))
    // Only the NVM shim exists: fall through to configured global directories instead.
    const onlyShim = windowsFixture([join(nvmHome, 'mnemon.exe'), 'C:\\Users\\u\\AppData\\Local\\pnpm\\mnemon.exe'], { PATH: nvmHome, NVM_HOME: nvmHome, PNPM_HOME: 'C:\\Users\\u\\AppData\\Local\\pnpm', USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local') })
    expect(samePath(findMnemonCommand({}, { platform: WIN, env: onlyShim.env, home: f.home, isExecutable: onlyShim.isExecutable })!)).toBe(samePath('C:\\Users\\u\\AppData\\Local\\pnpm\\mnemon.exe'))
    expect(isWindowsNvmShimExecutable(join(nvmHome, 'mnemon.exe'), WIN, { NVM_HOME: nvmHome })).toBe(true)
    expect(isWindowsNvmShimExecutable(nvmHome.replaceAll('/', '\\') + '\\mnemon.exe', WIN, { NVM_HOME: nvmHome.replaceAll('/', '\\') })).toBe(true)
    expect(isWindowsNvmShimExecutable(join(pathDir, 'mnemon.exe'), WIN, { NVM_HOME: nvmHome })).toBe(false)
    expect(isWindowsNvmShimExecutable(join(nvmHome, 'mnemon.exe'), 'linux', { NVM_HOME: nvmHome })).toBe(false)
  })

  it('reads pnpm global-bin-dir and config.yaml globalBinDir, npm prefix and env overrides from user-level files only', () => {
    const home = root()
    const pnpmHome = join(home, 'pnpm-config')
    mkdirSync(pnpmHome, { recursive: true })
    mkdirSync(join(home, 'project'), { recursive: true })
    // A project-level .npmrc must never influence discovery: it is not read at all.
    writeFileSync(join(home, '.npmrc'), 'global-bin-dir=' + JSON.stringify(join(home, 'from-npmrc')) + '\nprefix=' + join(home, 'npm-prefix') + '\nyarn-prefix=' + join(home, 'ignored-yarn') + '\n')
    const env = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), PNPM_CONFIG_HOME: pnpmHome, PATH: '' }
    const bins = configuredWindowsBins(env, home)
    expect(bins).toContain(join(home, 'from-npmrc'))
    expect(bins).toContain(join(home, 'npm-prefix', 'node_modules', '.bin'))
    expect(bins).toContain(join(home, 'AppData', 'Local', 'Yarn', 'bin'))
    expect(bins).toContain(join(home, 'AppData', 'Local', 'pnpm'))
    // pnpm rc global-bin-dir is used when .npmrc names no global-bin-dir (user .npmrc wins over pnpm rc).
    writeFileSync(join(home, '.npmrc'), 'prefix=' + join(home, 'npm-prefix') + '\n')
    writeFileSync(join(pnpmHome, 'rc'), 'global-bin-dir=' + join(home, 'pnpm-rc-bin') + '\n')
    expect(configuredWindowsBins(env, home)[0]).toBe(join(home, 'pnpm-rc-bin'))
    // config.yaml globalBinDir has priority over rc.
    writeFileSync(join(pnpmHome, 'config.yaml'), 'globalBinDir: ' + JSON.stringify(join(home, 'pnpm-yaml-bin')) + '\n')
    expect(configuredWindowsBins(env, home)[0]).toBe(join(home, 'pnpm-yaml-bin'))
    // Environment override wins over every file.
    expect(configuredWindowsBins({ ...env, PNPM_CONFIG_GLOBAL_BIN_DIR: join(home, 'env-bin') }, home)[0]).toBe(join(home, 'env-bin'))
  })

  it('finds the native exe in pnpm global-bin-dir, PNPM_HOME, NPM_CONFIG_PREFIX and the default npm/Yarn/pnpm dirs', () => {
    const home = root()
    const pnpmHome = join(home, 'pnpm-config'); mkdirSync(pnpmHome, { recursive: true })
    writeFileSync(join(pnpmHome, 'config.yaml'), 'globalBinDir: ' + join(home, 'custom-bin') + '\n')
    const base = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), PNPM_CONFIG_HOME: pnpmHome, PATH: '' }
    const look = (present: string[], env: NodeJS.ProcessEnv = base) => {
      const exists = new Set(present.map(samePath))
      return findMnemonCommand({}, { platform: WIN, env, home, isExecutable: (path: string) => exists.has(samePath(path)) })
    }
    expect(samePath(look([join(home, 'custom-bin', 'mnemon.exe')])!)).toBe(samePath(join(home, 'custom-bin', 'mnemon.exe')))
    expect(samePath(look([join(home, 'AppData', 'Roaming', 'npm', 'mnemon.exe')])!)).toBe(samePath(join(home, 'AppData', 'Roaming', 'npm', 'mnemon.exe')))
    expect(samePath(look([join(home, 'AppData', 'Local', 'Yarn', 'bin', 'mnemon.exe')])!)).toBe(samePath(join(home, 'AppData', 'Local', 'Yarn', 'bin', 'mnemon.exe')))
    expect(samePath(look([join(home, 'AppData', 'Local', 'pnpm', 'bin', 'mnemon.exe')])!)).toBe(samePath(join(home, 'AppData', 'Local', 'pnpm', 'bin', 'mnemon.exe')))
    expect(samePath(look([join(home, 'npm-prefix', 'mnemon.exe')], { ...base, NPM_CONFIG_PREFIX: join(home, 'npm-prefix') })!)).toBe(samePath(join(home, 'npm-prefix', 'mnemon.exe')))
    // A bare mnemon.cmd in a configured directory is only accepted when its text names the official package launcher.
    expect(look([join(home, 'custom-bin', 'mnemon.cmd')])).toBeUndefined()
  })

  it('recognizes Yarn Classic and npm .cmd shims through their official package launcher text', () => {
    const home = root()
    const yarnBin = join(home, 'AppData', 'Local', 'Yarn', 'bin'); const global = join(home, 'AppData', 'Local', 'Yarn', 'Data', 'global', 'node_modules', '@mnemon-dev', 'mnemon')
    mkdirSync(yarnBin, { recursive: true }); mkdirSync(join(global, 'bin'), { recursive: true })
    writeFileSync(join(global, 'package.json'), JSON.stringify({ name: '@mnemon-dev/mnemon', version: '0.2.10' }))
    writeFileSync(join(global, 'bin', 'mnemon.js'), '// js entry')
    writeFileSync(join(yarnBin, 'mnemon.cmd'), '@echo off\r\nnode "%dp0%\\..\\Data\\global\\node_modules\\@mnemon-dev\\mnemon\\bin\\mnemon.js" %*\r\n')
    const env = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), PATH: yarnBin + ';' + join(home, 'AppData', 'Local', 'Yarn') }
    // The real file exists, so use the real executable check (isMnemonExecutable uses stat/access) rather than a mock set.
    const found = findMnemonCommand({}, { platform: WIN, env, home, resolveBundled: () => undefined })
    expect(found?.toLowerCase()).toBe(join(yarnBin, 'mnemon.cmd').toLowerCase())
  })
})

describe('P1-1 bundled Mnemon CLI four-level resolution', () => {
  const LINUX = 'linux' as NodeJS.Platform
  function linuxFixture(present: string[], extraEnv: Record<string, string> = {}) {
    const home = '/home/tester'
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', ...extraEnv }
    const set = new Set(present)
    return { home, env, isExecutable: (path: string) => set.has(path) }
  }

  it('resolves in the exact priority order: cliPath > bundled > MNEMON_CLI_PATH > PATH', () => {
    const paths = {
      explicit: '/opt/custom/mnemon',
      bundled: '/bundled/@mnemon-dev/mnemon/bin/mnemon.js',
      env: '/opt/env/mnemon',
      path: '/tools/bin/mnemon',
    }
    const f = linuxFixture(Object.values(paths), { PATH: '/tools/bin', MNEMON_CLI_PATH: paths.env })
    const opts = { platform: LINUX, env: f.env, home: f.home, isExecutable: f.isExecutable, resolveBundled: () => paths.bundled }

    expect(findMnemonCommand({ cliPath: paths.explicit }, opts)).toBe(paths.explicit)
    // Blank cliPath behaves as unconfigured and falls through to bundled CLI.
    expect(findMnemonCommand({ cliPath: '  ' }, opts)).toBe(paths.bundled)
    expect(findMnemonCommand({}, opts)).toBe(paths.bundled)
    // Bundled missing -> MNEMON_CLI_PATH next.
    expect(findMnemonCommand({}, { ...opts, resolveBundled: () => undefined })).toBe(paths.env)
    // Bundled and MNEMON_CLI_PATH both missing -> PATH fallback.
    expect(findMnemonCommand({}, { ...opts, resolveBundled: () => undefined, env: { PATH: '/tools/bin' } })).toBe(paths.path)
  })

  it('resolves level 3 and level 4 identically on win32 when bundled package is absent', () => {
    const envBin = 'C:\\Tools\\env\\mnemon.exe'
    const pathBin = 'C:\\Tools\\path\\mnemon.exe'
    const home = 'C:\\Users\\tester'
    const isExecutable = (p: string) => [envBin, pathBin].some(x => samePath(x) === samePath(p))
    expect(findMnemonCommand({}, {
      platform: WIN, home, isExecutable, resolveBundled: () => undefined,
      env: { PATH: 'C:\\Tools\\path', MNEMON_CLI_PATH: envBin },
    })).toBe(envBin)
    expect(samePath(findMnemonCommand({}, {
      platform: WIN, home, isExecutable, resolveBundled: () => undefined,
      env: { PATH: 'C:\\Tools\\path' },
    })!)).toBe(samePath(pathBin))
  })

  it('never overrides an explicit missing bare cliPath with bundled or env binaries', () => {
    const bundled = '/bundled/mnemon'
    expect(findMnemonCommand({ cliPath: 'missing-custom' }, {
      platform: LINUX, env: { PATH: '/tools', MNEMON_CLI_PATH: '/other/mnemon' }, home: '/unused',
      isExecutable: p => p === bundled || p === '/other/mnemon',
      resolveBundled: () => bundled,
    })).toBeUndefined()
  })

  it('resolves the real installed optionalDependency @mnemon-dev/mnemon and runs --version (0.2.10)', () => {
    const bundled = defaultBundledMnemonCommand({ platform: process.platform, isExecutable: isMnemonExecutable })
    expect(bundled, 'bundled launcher from @mnemon-dev/mnemon').toBeDefined()
    expect(bundled!.replaceAll('\\', '/')).toContain('/@mnemon-dev/mnemon/')
    expect(isMnemonExecutable(bundled!)).toBe(true)

    // Default findMnemonCommand (no overrides) must pick the bundled package when env unset.
    const envWithoutMnemon: NodeJS.ProcessEnv = { ...process.env }
    delete envWithoutMnemon.MNEMON_CLI_PATH
    expect(findMnemonCommand({}, { env: envWithoutMnemon })).toBe(bundled)

    const invocation = resolveMnemonInvocation(bundled!, ['--version'])
    const probe = spawnSync(invocation.command, invocation.args, { encoding: 'utf8', timeout: 20_000, windowsHide: true })
    expect(probe.status, probe.stderr).toBe(0)
    expect(probe.stdout + probe.stderr).toContain('0.2.10')

    const dataDir = root()
    const runner = createRunner(resolveConfig({ dataDir }))
    expect(runner.command).toBe(bundled)
    expect(runner.commandFound).toBe(true)
  })

  it('createRunner resolves bundled CLI and can execute --version against a temp dataDir', async () => {
    const dataDir = root()
    const runner = createRunner(resolveConfig({ dataDir }))
    expect(runner.commandFound).toBe(true)
    expect(runner.command.replaceAll('\\', '/')).toContain('/@mnemon-dev/mnemon/')
    const out = await runner.runText(['--version'], { globalFlags: false })
    expect(out).toContain('0.2.10')
  })
})

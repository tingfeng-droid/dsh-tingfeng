import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { configuredWindowsBins, findMnemonCommand, isWindowsNvmShimExecutable } from '../src/native-cli.ts'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
function root(): string { const dir = mkdtempSync(join(tmpdir(), 'tf-cli-lookup-')); roots.push(dir); return dir }

const WIN = 'win32' as NodeJS.Platform
/** Every path that "exists" for the lookup is listed here; no real Windows environment is modified. */
function windowsFixture(present: string[], extraEnv: Record<string, string | undefined> = {}) {
  const home = root()
  const env: NodeJS.ProcessEnv = { PATH: '', USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local'), APPDATA: join(home, 'AppData', 'Roaming'), ...extraEnv }
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key]
  const exists = new Set(present.map(p => p.toLowerCase()))
  return {
    home, env,
    isExecutable: (path: string) => exists.has(path.toLowerCase()),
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
    expect(findMnemonCommand({}, { platform: WIN, env: f.env, home: f.home, isExecutable: f.isExecutable })).toBe(join(pathDir, 'mnemon.exe'))
    // Only the NVM shim exists: fall through to configured global directories instead.
    const onlyShim = windowsFixture([join(nvmHome, 'mnemon.exe'), 'C:\\Users\\u\\AppData\\Local\\pnpm\\mnemon.exe'], { PATH: nvmHome, NVM_HOME: nvmHome, PNPM_HOME: 'C:\\Users\\u\\AppData\\Local\\pnpm', USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local') })
    expect(findMnemonCommand({}, { platform: WIN, env: onlyShim.env, home: f.home, isExecutable: onlyShim.isExecutable })).toBe('C:\\Users\\u\\AppData\\Local\\pnpm\\mnemon.exe')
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
      const exists = new Set(present.map(p => p.toLowerCase()))
      return findMnemonCommand({}, { platform: WIN, env, home, isExecutable: (path: string) => exists.has(path.toLowerCase()) })
    }
    expect(look([join(home, 'custom-bin', 'mnemon.exe')])).toBe(join(home, 'custom-bin', 'mnemon.exe'))
    expect(look([join(home, 'AppData', 'Roaming', 'npm', 'mnemon.exe')])).toBe(join(home, 'AppData', 'Roaming', 'npm', 'mnemon.exe'))
    expect(look([join(home, 'AppData', 'Local', 'Yarn', 'bin', 'mnemon.exe')])).toBe(join(home, 'AppData', 'Local', 'Yarn', 'bin', 'mnemon.exe'))
    expect(look([join(home, 'AppData', 'Local', 'pnpm', 'bin', 'mnemon.exe')])).toBe(join(home, 'AppData', 'Local', 'pnpm', 'bin', 'mnemon.exe'))
    expect(look([join(home, 'npm-prefix', 'mnemon.exe')], { ...base, NPM_CONFIG_PREFIX: join(home, 'npm-prefix') })).toBe(join(home, 'npm-prefix', 'mnemon.exe'))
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
    const found = findMnemonCommand({}, { platform: WIN, env, home })
    expect(found?.toLowerCase()).toBe(join(yarnBin, 'mnemon.cmd').toLowerCase())
  })
})

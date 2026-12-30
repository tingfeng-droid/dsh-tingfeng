import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join, posix, resolve, win32 } from 'node:path'

interface NpmManifest { name?: string; version?: string; optionalDependencies?: Record<string, string> }
function manifest(path: string): NpmManifest | undefined {
  try { return JSON.parse(readFileSync(path, 'utf8')) as NpmManifest } catch { return undefined }
}
function samePath(left: string, right: string): boolean {
  try { return realpathSync(left) === realpathSync(right) } catch { return false }
}
const MNEMON_NPM_PACKAGE = '@mnemon-dev/mnemon'

/** Execute JavaScript with the Host binary even when it is Electron's GUI executable. */
export function nodeLauncherEnvironment(environment: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  // Windows treats environment keys case-insensitively. Emit a single spelling,
  // and do not restore keys deliberately removed by saved embedding overrides.
  const inherited = Object.fromEntries(Object.entries(environment).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'))
  return { ...inherited, ELECTRON_RUN_AS_NODE: '1' }
}

export function mnemonNpmLauncher(command: string): string | undefined {
  let realCommand = command
  try { realCommand = realpathSync(command) } catch {}
  const root = dirname(dirname(realCommand))
  if (manifest(join(root, 'package.json'))?.name === MNEMON_NPM_PACKAGE
    && samePath(realCommand, join(root, 'bin/mnemon.js'))) return realCommand
  // npm's Windows shim is a sibling of node_modules and cannot be spawned
  // directly with shell:false. Validate it, then use the JavaScript launcher.
  if (/\.cmd$/i.test(command)) {
    const launcher = join(dirname(command), 'node_modules', MNEMON_NPM_PACKAGE, 'bin/mnemon.js')
    try {
      if (manifest(join(dirname(dirname(launcher)), 'package.json'))?.name === MNEMON_NPM_PACKAGE
        && existsSync(launcher) && readFileSync(command, 'utf8').replaceAll('\\', '/').includes('node_modules/@mnemon-dev/mnemon/bin/mnemon.js')) return launcher
    } catch {}
    // Yarn Classic writes a multi-layer shim: %LOCALAPPDATA%\Yarn\bin\mnemon.cmd points at
    // ..\Data\global\node_modules\@mnemon-dev\mnemon\bin\mnemon.js. Read the launcher the
    // shim names, verify its package identity, and execute it with Node (never the .cmd itself).
    try {
      const script = readFileSync(command, 'utf8').replaceAll('\\', '/')
      const match = /([^"\r\n]*node_modules\/@mnemon-dev\/mnemon\/bin\/mnemon\.js)/u.exec(script)
      if (match !== null) {
        // Yarn's shim spells the directory as %dp0% (the file's own folder); strip that prefix and
        // resolve what remains from the shim's folder, keeping ..\Data\global intact.
        const relativeTarget = match[1]!.trim().replace(/^~?\/?/u, '').replace(/^(?:%~?dp0%)?[\\/]*/iu, '')
        const candidates = [resolve(dirname(command), relativeTarget), resolve(dirname(command), '..', 'Data', 'global', relativeTarget)]
        for (const candidate of candidates) {
          const launcher = resolve(candidate)
          if (existsSync(launcher) && manifest(join(dirname(dirname(launcher)), 'package.json'))?.name === MNEMON_NPM_PACKAGE) return launcher
        }
      }
    } catch {}
  }
  return undefined
}

/** Windows NVM for Windows v2 shim mode puts hard-linked proxy programs in NVM_HOME; never execute those as a CLI. */
export function isWindowsNvmShimExecutable(path: string, platform = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  if (platform !== 'win32') return false
  const nvmHome = envValue(env, 'NVM_HOME', 'win32')?.trim()
  if (nvmHome === undefined || nvmHome === '') return false
  const relative = win32.relative(hostToWin32(nvmHome), hostToWin32(path))
  return relative !== '' && !relative.startsWith('..') && !win32.isAbsolute(relative)
}

/** The version of the recognized npm package behind a launcher, for crash diagnostics. */
export function mnemonNpmPackageVersion(command: string): string | undefined {
  const launcher = mnemonNpmLauncher(command)
  if (launcher === undefined) return undefined
  const version = manifest(join(dirname(dirname(launcher)), 'package.json'))?.version
  return typeof version === 'string' ? version : undefined
}

/** Resolve only the platform package pinned by the recognized official launcher. */
function npmNativeBinary(launcher: string): string | undefined {
  const pkg = manifest(join(dirname(dirname(launcher)), 'package.json'))
  const target = `${process.platform}-${process.arch}`
  const alias = `${MNEMON_NPM_PACKAGE}-${target}`
  const version = typeof pkg?.version === 'string' ? `${pkg.version}-${target}` : undefined
  if (version === undefined || pkg?.optionalDependencies?.[alias] !== `npm:${MNEMON_NPM_PACKAGE}@${version}`) return undefined
  try {
    // Resolve from this launcher (including nested/pnpm installs), never from
    // the Host's node_modules or a guessed global npm prefix.
    // Avoid require.resolve's cached symlink target after a package-manager
    // update while DSH is still running.
    const packagePath = createRequire(launcher).resolve.paths(alias)?.map(path => join(path, alias, 'package.json')).find(existsSync)
    if (packagePath === undefined) return undefined
    const native = manifest(packagePath)
    if (native?.name !== MNEMON_NPM_PACKAGE || native.version !== version) return undefined
    const binary = join(dirname(packagePath), 'bin', process.platform === 'win32' ? 'mnemon.exe' : 'mnemon')
    return isMnemonExecutable(binary) ? binary : undefined
  } catch {
    // Preserve the launcher's diagnostics for missing optional dependencies or
    // a future npm layout we do not recognize.
    return undefined
  }
}

/** Keep CLI subprocesses under our windowsHide, timeout and cancellation policy. */
export function resolveMnemonInvocation(command: string, args: readonly string[], env?: NodeJS.ProcessEnv): {
  command: string; args: string[]; env?: NodeJS.ProcessEnv
} {
  const launcher = mnemonNpmLauncher(command)
  if (launcher !== undefined) {
    // The npm wrapper's nested spawn does not hide Windows console windows.
    // Its update command owns npm provenance, so retain that special entry.
    const binary = args.length === 1 && args[0] === 'update' ? undefined : npmNativeBinary(launcher)
    if (binary === undefined) return { command: process.execPath, args: [launcher, ...args], env: nodeLauncherEnvironment(env) }
    command = binary
  }
  return { command, args: [...args], ...(env === undefined ? {} : { env }) }
}

const UNIX_COMMON_CLI_PATHS = [
  '~/.local/bin/mnemon',
  '/opt/homebrew/bin/mnemon',
  '/usr/local/bin/mnemon',
  '/usr/bin/mnemon',
] as const

export interface CommandDiscoveryOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  isExecutable?: (path: string) => boolean
  /** Override bundled-CLI discovery (mainly for tests); default resolves the optional @mnemon-dev/mnemon dependency. */
  resolveBundled?: (context: { platform: NodeJS.Platform; isExecutable: (path: string) => boolean }) => string | undefined
}

function pathApi(platform: NodeJS.Platform): typeof posix | typeof win32 {
  return platform === 'win32' ? win32 : posix
}
/** A win32 spelling of a concrete directory on this machine (for simulated-Windows lookups). */
function hostToWin32(path: string): string {
  return process.platform === 'win32' ? path : path.replaceAll('/', '\\')
}
/** The host spelling of a win32 path, so existence can be checked across platforms in tests. */
function win32ToHost(path: string): string {
  return process.platform === 'win32' ? path : win32.normalize(path).replaceAll('\\', '/')
}

function expandHome(path: string, home = homedir(), platform = process.platform): string {
  if (path === '~') return home
  if (path.startsWith('~/') || path.startsWith('~\\')) return pathApi(platform).join(platform === 'win32' ? hostToWin32(home) : home, path.slice(2))
  return path
}

function envValue(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== 'win32') return env[name]
  const key = Object.keys(env).find(candidate => candidate.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : env[key]
}

export function isMnemonExecutable(path: string, platform = process.platform): boolean {
  if (platform === 'win32' && win32.extname(path).toLowerCase() !== '.exe' && mnemonNpmLauncher(path) === undefined) return false
  try {
    accessSync(path, platform === 'win32' ? constants.F_OK : constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

const PACKAGE_BIN_ENV_KEYS = ['PNPM_CONFIG_GLOBAL_BIN_DIR', 'NPM_CONFIG_GLOBAL_BIN_DIR', 'NPM_CONFIG_PREFIX', 'NPM_CONFIG_USERCONFIG', 'NPM_CONFIG_GLOBALCONFIG', 'PNPM_CONFIG_HOME', 'XDG_CONFIG_HOME', 'YARN_PREFIX', 'YARN_CONFIG_PREFIX'] as const

function iniSettings(text: string): string {
  // Strip comments line by line; only top-level key=value lines are read.
  return text.split(/\r?\n/u).map(line => line.replace(/^[ \t]*[#;].*$/u, '')).join('\n')
}
function unquote(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  if (trimmed.startsWith('~')) return undefined // expansion needs the home directory; handled by the caller through explicit paths
  return trimmed.replace(/^"(.*)"$/u, '$1').replace(/^'(.*)'$/u, '$1').trim()
}
function readText(path: string): string | undefined {
  try { return readFileSync(win32ToHost(path), 'utf8') } catch { return undefined }
}

/**
 * Global command directories configured by pnpm, npm and Yarn Classic on Windows.
 * Only user- and machine-level configuration is read (never a project's .npmrc):
 *   - npm: NPM_CONFIG_PREFIX, npm_config_global_bin_dir, ~/.npmrc global-bin-dir / prefix
 *   - pnpm: PNPM_CONFIG_GLOBAL_BIN_DIR, pnpm config/rc global-bin-dir, config/config.yaml globalBinDir
 *   - Yarn Classic: the configured prefix/bin, YARN_PREFIX, %LOCALAPPDATA%\Yarn\bin
 * Explicit PATH and cliPath matches still win because callers check them first.
 */
export function configuredWindowsBins(env: NodeJS.ProcessEnv, home: string): string[] {
  const home32 = hostToWin32(home)
  const get = (name: string): string | undefined => envValue(env, name, 'win32')?.trim()
  /** An absolute directory from the environment: Windows spelling, or the host's own absolute spelling under simulation. */
  const envDir = (value: string | undefined): string | undefined => {
    const v = value?.trim(); if (v === undefined || v === '') return undefined
    const w = hostToWin32(v)
    return win32.isAbsolute(w) ? win32.normalize(w) : undefined
  }
  const directory = (value: string | undefined): string | undefined => { const v = unquote(value); return v !== undefined && win32.isAbsolute(v) ? win32.normalize(v) : undefined }
  const localAppData = envDir(get('LOCALAPPDATA')) ?? win32.join(home32, 'AppData', 'Local')
  const appData = envDir(get('APPDATA')) ?? win32.join(home32, 'AppData', 'Roaming')
  const userNpmrc = envDir(get('NPM_CONFIG_USERCONFIG')) ?? win32.join(home32, '.npmrc')
  const user = iniSettings(readText(userNpmrc) ?? '')
  const globalBin = /^[ \t]*global-bin-dir[ \t]*=[ \t]*(.+)$/imu
  const prefix = /^[ \t]*prefix[ \t]*=[ \t]*(.+)$/imu
  const xdg = envDir(get('XDG_CONFIG_HOME'))
  const pnpmHomeEnv = envDir(get('PNPM_HOME'))
  const pnpmConfigDir = envDir(get('PNPM_CONFIG_HOME')) ?? (xdg !== undefined ? win32.join(xdg, 'pnpm') : win32.join(localAppData, 'pnpm', 'config'))
  const pnpmRc = iniSettings(readText(win32.join(pnpmConfigDir, 'rc')) ?? '')
  const pnpmYaml = iniSettings(readText(win32.join(pnpmConfigDir, 'config.yaml')) ?? '')
  const nvm = envDir(get('NVM_SYMLINK'))
  const npmGlobal = envDir(get('NPM_CONFIG_GLOBALCONFIG')) ?? (nvm !== undefined ? win32.join(nvm, 'etc', 'npmrc') : undefined)
  const npmGlobalText = iniSettings(npmGlobal === undefined ? '' : readText(npmGlobal) ?? '')
  const pnpmBin = envDir(get('PNPM_CONFIG_GLOBAL_BIN_DIR'))
    ?? envDir(get('NPM_CONFIG_GLOBAL_BIN_DIR'))
    ?? directory(pnpmYaml.match(/^globalBinDir:[ \t]*(.+)$/mu)?.[1])
    ?? directory(user.match(globalBin)?.[1])
    ?? directory(pnpmRc.match(globalBin)?.[1])
  const npmPrefix = envDir(get('NPM_CONFIG_PREFIX'))
    ?? directory(user.match(prefix)?.[1])
    ?? directory(npmGlobalText.match(prefix)?.[1])
  const yarnPrefixSetting = /^[ \t]*prefix[ \t]*:[ \t]*(.+)$/mu.exec(readText(win32.join(home32, '.yarnrc')) ?? '')?.[1]
  const yarnPrefix = envDir(get('YARN_PREFIX')) ?? directory(unquote(yarnPrefixSetting))
  const bins: Array<string | undefined> = [
    pnpmBin,
    npmPrefix === undefined ? undefined : win32.join(npmPrefix, 'node_modules', '.bin'),
    npmPrefix,
    yarnPrefix === undefined ? undefined : win32.join(yarnPrefix, 'bin'),
    yarnPrefix,
    win32.join(localAppData, 'Yarn', 'bin'),
    pnpmHomeEnv, pnpmHomeEnv === undefined ? undefined : win32.join(pnpmHomeEnv, 'bin'),
    nvm,
    win32.join(localAppData, 'pnpm'), win32.join(localAppData, 'pnpm', 'bin'), win32.join(appData, 'npm'),
    win32.join(nvm ?? win32.join(appData, '..', 'Local'), 'Data', 'global', 'node_modules', '.bin'),
  ]
  return [...new Set(bins.filter((value): value is string => value !== undefined && win32.isAbsolute(value)).map(win32ToHost))]
}

function windowsCommonCliPaths(env: NodeJS.ProcessEnv, home: string): string[] {
  const candidates: string[] = []
  const goBin = envValue(env, 'GOBIN', 'win32')?.trim()
  if (goBin !== undefined && win32.isAbsolute(goBin)) candidates.push(win32.join(goBin, 'mnemon.exe'))

  const goPath = envValue(env, 'GOPATH', 'win32')?.trim()
  const goPathRoot = goPath?.split(win32.delimiter).map(candidate => candidate.trim())
    .find(candidate => candidate !== '' && win32.isAbsolute(candidate))
  const goInstallRoot = goPathRoot ?? win32.join(home, 'go')
  candidates.push(win32.join(goInstallRoot, 'bin', 'mnemon.exe'))

  const localAppData = envValue(env, 'LOCALAPPDATA', 'win32')?.trim()
  if (localAppData !== undefined && win32.isAbsolute(localAppData)) {
    candidates.push(win32.join(localAppData, 'Programs', 'mnemon', 'mnemon.exe'))
  }
  const programFiles = envValue(env, 'ProgramFiles', 'win32')?.trim()
  if (programFiles !== undefined && win32.isAbsolute(programFiles)) {
    candidates.push(win32.join(programFiles, 'mnemon', 'mnemon.exe'))
  }
  return [...new Set(candidates)]
}

function commonCliPaths(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  if (platform === 'win32') {
    const configured = configuredWindowsBins(env, home).flatMap(dir => [win32.join(dir, 'mnemon.exe'), win32.join(dir, 'mnemon.cmd')])
    return [...new Set([...configured, ...windowsCommonCliPaths(env, home)])]
  }
  return UNIX_COMMON_CLI_PATHS.map(candidate => expandHome(candidate, home, platform))
}

/**
 * Resolve the Mnemon CLI shipped with this package as the optional
 * `@mnemon-dev/mnemon` dependency. Returns its npm JavaScript launcher when
 * present; `resolveMnemonInvocation` maps that launcher to the platform binary
 * under our own spawn policy (windowsHide, timeout, cancellation).
 */
export function defaultBundledMnemonCommand(
  context: { platform: NodeJS.Platform; isExecutable: (path: string) => boolean },
): string | undefined {
  try {
    const require = createRequire(import.meta.url)
    const launcher = require.resolve(`${MNEMON_NPM_PACKAGE}/bin/mnemon.js`)
    return context.isExecutable(launcher) ? launcher : undefined
  } catch {
    return undefined
  }
}

/** Locate the local Mnemon binary without invoking a shell: cliPath -> bundled CLI -> MNEMON_CLI_PATH -> PATH / global bins. */
export function findMnemonCommand(
  config: { cliPath?: string | undefined },
  options: CommandDiscoveryOptions = {},
): string | undefined {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const isExecutable = options.isExecutable ?? (path => isMnemonExecutable(path, platform))
  const paths = pathApi(platform)
  const resolveCommand = (command: string): string | undefined => {
    const expanded = expandHome(command, home, platform)
    const hostPath = (value: string): string => platform === 'win32' ? win32ToHost(value) : value
    // Explicit paths remain authoritative even when missing, so execution
    // reports the configured path instead of silently choosing another CLI.
    if (expanded.includes('/') || expanded.includes('\\')) return expanded
    const names = platform === 'win32' && paths.extname(expanded) === '' ? [`${expanded}.exe`, `${expanded}.cmd`] : [expanded]
    for (const directory of (envValue(env, 'PATH', platform) ?? '').split(paths.delimiter)) {
      if (directory === '') continue
      for (const name of names) {
        const path = hostPath(paths.join(directory, name))
        if (/\.exe$/i.test(name) && isWindowsNvmShimExecutable(path, platform, env)) continue
        if (/\.cmd$/i.test(name) && mnemonNpmLauncher(path) === undefined) continue
        if (isExecutable(path)) return path
      }
    }
    return undefined
  }
  if (typeof config.cliPath === 'string' && config.cliPath.trim() !== '') return resolveCommand(config.cliPath)
  // Bundled CLI (optional @mnemon-dev/mnemon dependency) is preferred over PATH and MNEMON_CLI_PATH,
  // unless the caller explicitly named cliPath above. Only take it when the injected executable check accepts it.
  const resolveBundled = options.resolveBundled ?? defaultBundledMnemonCommand
  try {
    const bundled = resolveBundled({ platform, isExecutable })
    if (bundled !== undefined && bundled.trim() !== '' && isExecutable(bundled)) return bundled
  } catch { /* fall through to environment and PATH */ }
  const envPath = envValue(env, 'MNEMON_CLI_PATH', platform)?.trim()
  if (envPath !== undefined && envPath !== '') {
    const path = resolveCommand(envPath)
    if (path !== undefined && isExecutable(path)) return path
  }
  const fromPath = resolveCommand('mnemon')
  if (fromPath !== undefined) return fromPath
  // Configured global directories (pnpm/npm/Yarn) come before guessed common locations; PATH still wins above.
  for (const path of commonCliPaths(platform, env, home)) {
    if (/\.cmd$/i.test(path) && mnemonNpmLauncher(path) === undefined) continue
    if (isExecutable(path)) return path
  }
  return undefined
}

import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

export interface WindowSize {
  width: number
  height: number
}

export const DEFAULT_WINDOW_SIZE: WindowSize = { width: 1280, height: 720 }

export interface StandaloneLaunchOptions {
  browser?: string
  size?: WindowSize
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
}

export interface StandaloneLaunchResult {
  launched: 'app' | 'browser'
  binary?: string
  url: string
}

const LINUX_BINARIES = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'brave-browser',
  'microsoft-edge',
  'microsoft-edge-stable',
]

function isExecutableFile(filePath: string): boolean {
  try {
    if (!statSync(filePath).isFile()) return false
    if (process.platform === 'win32') return true
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve a macOS `.app` bundle directory to its executable inside `Contents/MacOS/`.
 */
export function resolveMacAppBundle(
  candidate: string,
  checkFile: (p: string) => boolean = isExecutableFile,
): string | null {
  const clean = candidate.replace(/\/+$/, '')
  if (!clean.endsWith('.app')) return null
  const appName = basename(clean, '.app')
  const inner = join(clean, 'Contents', 'MacOS', appName)
  return checkFile(inner) ? inner : null
}

function resolveOnPath(
  name: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  checkFile: (p: string) => boolean,
): string | null {
  const pathEnv = env.PATH || env.Path || ''
  const sep = platform === 'win32' ? ';' : ':'
  const names =
    platform === 'win32' && !name.toLowerCase().endsWith('.exe') ? [name, `${name}.exe`] : [name]
  for (const rawDir of pathEnv.split(sep)) {
    const dir = platform === 'win32' ? rawDir.trim().replace(/^"+|"+$/g, '') : rawDir
    if (!dir) continue
    for (const candidate of names) {
      const full = join(dir, candidate)
      if (checkFile(full)) return full
    }
  }
  return null
}

function platformCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'darwin') {
    const home = env.HOME || homedir()
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ]
  }
  if (platform === 'win32') {
    const roots = [
      env.PROGRAMFILES,
      env['PROGRAMFILES(X86)'],
      env.LOCALAPPDATA,
      'C:\\Program Files',
      'C:\\Program Files (x86)',
    ].filter((r): r is string => Boolean(r))
    const rels = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Chromium\\Application\\chrome.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
    ]
    const out: string[] = []
    for (const root of roots) {
      for (const rel of rels) out.push(join(root, rel))
    }
    return out
  }
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/brave-browser',
    '/usr/bin/microsoft-edge',
  ]
}

export function findChromeBinary(
  options: {
    explicit?: string
    platform?: NodeJS.Platform
    env?: NodeJS.ProcessEnv
    checkFile?: (p: string) => boolean
  } = {},
): string | null {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const checkFile = options.checkFile ?? isExecutableFile

  const resolveExplicit = (raw: string): string | null => {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (platform === 'darwin') {
      const bundleBin = resolveMacAppBundle(trimmed, checkFile)
      if (bundleBin) return bundleBin
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      const abs = resolve(trimmed)
      return checkFile(abs) ? abs : null
    }
    return resolveOnPath(trimmed, env, platform, checkFile)
  }

  if (options.explicit !== undefined) {
    return resolveExplicit(options.explicit)
  }

  const fromEnv = env.OPENPIANO_BROWSER || env.CHROME_PATH
  if (fromEnv) {
    const found = resolveExplicit(fromEnv)
    if (found) return found
  }

  if (platform === 'linux') {
    for (const bin of LINUX_BINARIES) {
      const onPath = resolveOnPath(bin, env, platform, checkFile)
      if (onPath) return onPath
    }
  }

  for (const candidate of platformCandidates(platform, env)) {
    if (checkFile(candidate)) return candidate
  }

  return null
}

export function parseWindowSize(raw: string): WindowSize {
  const match = /^\s*(\d+)\s*[xX,]\s*(\d+)\s*$/.exec(raw)
  if (!match) {
    throw Error(`Invalid window size "${raw}". Use WxH (for example, 1280x720 or 1440x900).`)
  }
  const width = Number(match[1])
  const height = Number(match[2])
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 320 ||
    width > 7680 ||
    height < 240 ||
    height > 4320
  ) {
    throw Error(`Window size "${raw}" is out of bounds (320x240 to 7680x4320).`)
  }
  return { width, height }
}

export function buildAppUrl(options: {
  baseUrl?: string
  port: number
  defaultPort: number
  mcp: boolean
}): string {
  const raw = options.baseUrl?.trim() || 'https://openpiano.net/'
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw Error(`Invalid URL: ${raw}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw Error(`URL must use http:// or https:// (got "${url.protocol}").`)
  }
  if (options.mcp && !url.searchParams.has('mcp')) {
    const param = options.port === options.defaultPort ? '1' : String(options.port)
    url.searchParams.set('mcp', param)
  }
  return url.toString()
}

export function buildStandaloneArgs(url: string, size: WindowSize = DEFAULT_WINDOW_SIZE): string[] {
  return [`--app=${url}`, `--window-size=${size.width},${size.height}`]
}

export function buildBrowserLaunchCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): [string, string[]] {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw Error(`Invalid URL: ${url}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Error(`Refusing to open non-HTTP URL: ${parsed.protocol}`)
  }
  const safeUrl = parsed.toString()
  if (platform === 'darwin') return ['open', [safeUrl]]
  // Avoid `cmd /c start` on Windows: shell metacharacters like `&` split URLs or execute commands.
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', safeUrl]]
  return ['xdg-open', [safeUrl]]
}

export function openBrowserUrl(
  url: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const [file, args] = buildBrowserLaunchCommand(url, platform)
  return new Promise((resolveOpen, rejectOpen) => {
    execFile(file, args, (err) => {
      if (err) rejectOpen(err)
      else resolveOpen()
    })
  })
}

export async function openStandaloneApp(
  url: string,
  options: StandaloneLaunchOptions = {},
): Promise<StandaloneLaunchResult> {
  const platform = options.platform ?? process.platform
  const size = options.size ?? DEFAULT_WINDOW_SIZE
  const binary = findChromeBinary({
    explicit: options.browser,
    platform,
    env: options.env,
  })

  if (!binary) {
    if (options.browser) {
      const hint = existsSync(options.browser)
        ? 'Path exists but is not an executable browser binary.'
        : 'File does not exist.'
      throw Error(`Browser binary not found at "${options.browser}". ${hint}`)
    }
    await openBrowserUrl(url, platform)
    return { launched: 'browser', url }
  }

  const args = buildStandaloneArgs(url, size)
  await new Promise<void>((resolveSpawn, rejectSpawn) => {
    const child = spawn(binary, args, {
      detached: true,
      stdio: 'ignore',
    })
    let settled = false
    child.once('error', (err) => {
      if (!settled) {
        settled = true
        rejectSpawn(err)
      }
    })
    child.once('spawn', () => {
      if (!settled) {
        settled = true
        child.unref()
        resolveSpawn()
      }
    })
  })

  return { launched: 'app', binary, url }
}

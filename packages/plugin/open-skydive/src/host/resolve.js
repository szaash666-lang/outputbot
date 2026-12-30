// Locate a pinned Open Skydive tree or a local install. Config and
// OPEN_SKYDIVE_HOME win over the repository snapshot.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url))

function isHome(dir) {
  if (!dir) return false
  return existsSync(join(dir, 'desktop', 'mcp.mjs')) || existsSync(join(dir, 'Open Skydive.exe')) || existsSync(join(dir, 'open-skydive'))
}

function walkRepoHome(start) {
  let dir = start
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'third_party', 'open-skydive')
    if (isHome(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

export function installedAppCandidates(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    return [
      join(local, 'Programs', 'Open Skydive', 'Open Skydive.exe'),
      join(local, 'open-skydive', 'Open Skydive.exe'),
    ]
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Open Skydive.app/Contents/MacOS/Open Skydive',
      join(homedir(), 'Applications', 'Open Skydive.app', 'Contents', 'MacOS', 'Open Skydive'),
    ]
  }
  return [
    '/usr/bin/open-skydive',
    '/usr/local/bin/open-skydive',
    join(homedir(), '.local', 'bin', 'open-skydive'),
  ]
}

export function resolveSkydiveHome({
  configHome,
  env = process.env,
  pluginDir = PLUGIN_ROOT,
  platform = process.platform,
} = {}) {
  const explicit = [configHome, env.OPEN_SKYDIVE_HOME].map(value => (typeof value === 'string' ? value.trim() : '')).find(Boolean)
  if (explicit) {
    const home = resolve(explicit)
    if (!isHome(home) && !existsSync(home)) {
      throw new Error(`Open Skydive home not found: ${home}`)
    }
    return { home, kind: existsSync(join(home, 'desktop', 'mcp.mjs')) ? 'source' : 'install' }
  }
  const repo = walkRepoHome(pluginDir)
  if (repo) return { home: repo, kind: 'source' }
  for (const candidate of installedAppCandidates(platform, env)) {
    if (existsSync(candidate)) return { home: candidate, kind: 'install' }
  }
  throw new Error('Open Skydive was not found. Set OPEN_SKYDIVE_HOME or keep third_party/open-skydive in the repository.')
}

export function sourceMcpPath(home) {
  return join(home, 'desktop', 'mcp.mjs')
}

export function electronBinary(home, platform = process.platform) {
  const bin = platform === 'win32' ? 'electron.cmd' : 'electron'
  const local = join(home, 'node_modules', '.bin', bin)
  return existsSync(local) ? local : undefined
}

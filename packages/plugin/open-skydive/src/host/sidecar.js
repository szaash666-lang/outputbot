// Start the observe bridge, optional Open Skydive desktop overlay, and report
// the MCP stdio command. MCP itself is launched by dsh-mcp-client.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { startObserveBridge } from './bridge.js'
import { sidecarEnv } from './env.js'
import { electronBinary, resolveSkydiveHome, sourceMcpPath } from './resolve.js'

const KILL_MS = 3_000

function killChild(child) {
  if (!child || child.killed || child.exitCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      resolve()
    }, KILL_MS)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    try { child.kill() } catch { resolve() }
  })
}

async function loadCapture(home, capture, env) {
  if (typeof capture === 'function') return capture
  const candidates = [home]
  try {
    const fallback = resolveSkydiveHome({ env })
    if (fallback.kind === 'source') candidates.push(fallback.home)
  } catch { /* no source tree beside an install */ }
  for (const dir of candidates) {
    const mcpPath = sourceMcpPath(dir)
    if (!existsSync(mcpPath)) continue
    const mod = await import(pathToFileURL(mcpPath).href)
    if (typeof mod.captureNative === 'function') return () => mod.captureNative()
  }
  throw new Error('Open Skydive MCP entry is missing; cannot capture the screen.')
}

function desktopLaunch(resolved, platform = process.platform) {
  if (resolved.kind === 'install') {
    return { command: resolved.home, args: [] }
  }
  const electron = electronBinary(resolved.home, platform)
  if (!electron) return undefined
  return { command: electron, args: ['.'], cwd: resolved.home }
}

export async function startSidecar({
  config = {},
  env = process.env,
  spawnProcess = spawn,
  capture,
  skipDesktop = config.skipDesktop === true,
} = {}) {
  const resolved = resolveSkydiveHome({ configHome: config.home, env })
  const token = randomBytes(32).toString('hex')
  const captureFn = await loadCapture(resolved.home, capture, env)
  const bridge = await startObserveBridge({ token, capture: captureFn })
  const childEnv = sidecarEnv({
    source: env,
    port: bridge.port,
    token,
    ocrLang: config.ocrLang || env.SKYDIVE_OCR_LANG || 'eng+chi_sim',
    valenUrl: config.valenUrl || env.VALEN_API_URL,
    valenModel: config.valenModel || env.VALEN_MODEL,
  })

  let desktop
  let desktopError
  if (!skipDesktop) {
    const launch = config.desktopCommand
      ? { command: config.desktopCommand, args: config.desktopArgs ?? [], cwd: resolved.kind === 'source' ? resolved.home : undefined }
      : desktopLaunch(resolved)
    if (launch) {
      try {
        desktop = spawnProcess(launch.command, launch.args, {
          cwd: launch.cwd,
          env: childEnv,
          stdio: 'ignore',
          windowsHide: true,
        })
      } catch (error) {
        desktopError = error?.message ?? String(error)
      }
    } else {
      desktopError = 'Open Skydive desktop overlay is not installed. Screen capture still uses the observe bridge; live Spotlight overlay needs Electron in the source tree or a local Open Skydive install.'
    }
  }

  const mcp = resolved.kind === 'install'
    ? { command: resolved.home, args: ['--skydive-mcp'] }
    : { command: process.execPath, args: [sourceMcpPath(resolved.home)] }

  return {
    home: resolved.home,
    kind: resolved.kind,
    port: bridge.port,
    token,
    env: childEnv,
    mcp,
    desktopStarted: Boolean(desktop),
    desktopError,
    status: () => ({
      home: resolved.home,
      kind: resolved.kind,
      desktopStarted: Boolean(desktop),
      desktopError: desktopError ?? null,
      bridgePort: bridge.port,
    }),
    async stop() {
      await killChild(desktop)
      await bridge.close()
    },
  }
}

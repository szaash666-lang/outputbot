import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { envHasSecrets } from '../src/host/env.js'
import { resolveSkydiveHome } from '../src/host/resolve.js'
import { startSidecar } from '../src/host/sidecar.js'

const repoHome = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'third_party', 'open-skydive')

test('resolveSkydiveHome finds the pinned repository snapshot', () => {
  const resolved = resolveSkydiveHome({
    env: {},
    pluginDir: join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'host'),
  })
  assert.equal(resolved.kind, 'source')
  assert.equal(resolved.home, repoHome)
})

test('sidecar starts a token bridge, skips desktop, and keeps secrets out of env', async (t) => {
  const sidecar = await startSidecar({
    config: { home: repoHome, skipDesktop: true },
    env: { PATH: process.env.PATH, OPENAI_API_KEY: 'sk-test', DSH_HOME: '/tmp/dsh' },
    capture: async () => 'data:image/png;base64,aaa',
    skipDesktop: true,
  })
  t.after(() => sidecar.stop())
  assert.equal(sidecar.kind, 'source')
  assert.equal(sidecar.mcp.command, process.execPath)
  assert.match(sidecar.mcp.args[0], /desktop[\\/]mcp\.mjs$/)
  assert.equal(sidecar.env.SKYDIVE_MCP_BRIDGE_ONLY, '1')
  assert.equal(sidecar.env.SKYDIVE_MCP_TOKEN, sidecar.token)
  assert.equal(envHasSecrets(sidecar.env), false)
  assert.equal(sidecar.desktopStarted, false)

  const status = await fetch(`http://127.0.0.1:${sidecar.port}/v1/status`, {
    headers: { authorization: `Bearer ${sidecar.token}` },
  })
  assert.equal(status.status, 200)
})

test('sidecar stop closes the bridge', async () => {
  const sidecar = await startSidecar({
    config: { home: repoHome, skipDesktop: true },
    capture: async () => 'data:image/png;base64,aaa',
    skipDesktop: true,
  })
  const port = sidecar.port
  const token = sidecar.token
  await sidecar.stop()
  await assert.rejects(() => fetch(`http://127.0.0.1:${port}/v1/status`, {
    headers: { authorization: `Bearer ${token}` },
  }))
})

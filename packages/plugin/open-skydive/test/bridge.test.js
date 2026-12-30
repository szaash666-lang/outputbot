import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startObserveBridge } from '../src/host/bridge.js'

const IMAGE = 'data:image/png;base64,aaa'

test('observe bridge requires the bearer token and refuses act', async (t) => {
  const bridge = await startObserveBridge({
    token: 'secret-token',
    capture: async () => IMAGE,
  })
  t.after(() => bridge.close())
  const base = `http://127.0.0.1:${bridge.port}`

  const denied = await fetch(`${base}/v1/status`)
  assert.equal(denied.status, 401)

  const status = await fetch(`${base}/v1/status`, { headers: { authorization: 'Bearer secret-token' } })
  assert.equal(status.status, 200)
  const body = await status.json()
  assert.equal(body.ok, true)
  assert.equal(body.guide, true)

  const observe = await fetch(`${base}/v1/observe`, { headers: { authorization: 'Bearer secret-token' } })
  assert.equal((await observe.json()).image, IMAGE)

  const act = await fetch(`${base}/v1/act`, {
    method: 'POST',
    headers: { authorization: 'Bearer secret-token', 'content-type': 'application/json' },
    body: JSON.stringify({ command: 'scroll down' }),
  })
  assert.equal(act.status, 403)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../plugin.js'
import { SYSTEM_PROMPT } from '../src/host/index.js'

test('apply registers a per-Bot Open Skydive plugin', async () => {
  const registered = []
  const ctx = {
    dsBotPlugins: {
      registerPlugin(spec) {
        registered.push(spec)
        return () => {}
      },
    },
    effect(fn) { return fn() },
  }
  await apply(ctx, {})
  assert.equal(registered.length, 1)
  assert.equal(registered[0].id, 'open-skydive')
  assert.deepEqual(registered[0].toolPrefixes, ['mcp__open-skydive__'])
  assert.equal(registered[0].supportsPerBot, true)
  assert.equal(typeof registered[0].mount, 'function')
})

test('system prompt tells the model to click with Computer Use', () => {
  assert.match(SYSTEM_PROMPT, /Computer Use/)
  assert.match(SYSTEM_PROMPT, /skydive_observe/)
  assert.match(SYSTEM_PROMPT, /skydive_act/)
})

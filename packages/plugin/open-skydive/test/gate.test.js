import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideSkydiveCall } from '../src/host/gate.js'

function rt({ enabled = true, level = 'view', takeover = false } = {}) {
  return {
    computerView: () => ({ enabled, bots: { bot1: { level } } }),
    computerLive: () => ({ bots: takeover ? { bot1: { state: 'user' } } : {} }),
  }
}

test('non-skydive tools pass through', () => {
  assert.deepEqual(decideSkydiveCall({ name: 'cua', rt: rt() }), { allow: true, pass: true })
})

test('computer use off denies observation', () => {
  const decision = decideSkydiveCall({
    name: 'mcp__open-skydive__skydive_observe',
    botId: 'bot1',
    rt: rt({ enabled: false }),
  })
  assert.equal(decision.allow, false)
  assert.match(decision.reason, /Computer use is off/)
})

test('bot level off denies observation', () => {
  const decision = decideSkydiveCall({
    name: 'mcp__open-skydive__skydive_observe',
    botId: 'bot1',
    botName: 'Scout',
    rt: rt({ level: 'off' }),
  })
  assert.equal(decision.allow, false)
  assert.match(decision.reason, /Scout/)
})

test('view level allows observe and annotate', () => {
  for (const tool of ['skydive_observe', 'skydive_annotate', 'skydive_verify', 'skydive_stop']) {
    const decision = decideSkydiveCall({
      name: `mcp__open-skydive__${tool}`,
      botId: 'bot1',
      rt: rt({ level: 'view' }),
      valen: false,
    })
    assert.equal(decision.allow, true, tool)
  }
})

test('skydive_act is denied even as dry-run', () => {
  const decision = decideSkydiveCall({
    name: 'mcp__open-skydive__skydive_act',
    args: { live: false, command: 'scroll down' },
    botId: 'bot1',
    rt: rt({ level: 'full' }),
  })
  assert.equal(decision.allow, false)
  assert.match(decision.reason, /Computer Use/)
})

test('user takeover blocks observation', () => {
  const decision = decideSkydiveCall({
    name: 'mcp__open-skydive__skydive_observe',
    botId: 'bot1',
    botName: 'Scout',
    rt: rt({ takeover: true }),
  })
  assert.equal(decision.allow, false)
  assert.match(decision.reason, /operating the computer/)
})

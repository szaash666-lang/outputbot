import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  hiddenToolNames,
  isSkydiveTool,
  publicToolName,
  rawToolName,
  toolPolicy,
} from '../src/host/catalog.js'

test('public MCP names use the open-skydive namespace', () => {
  assert.equal(publicToolName('skydive_observe'), 'mcp__open-skydive__skydive_observe')
  assert.equal(rawToolName('mcp__open-skydive__skydive_observe'), 'skydive_observe')
  assert.equal(isSkydiveTool('cua'), false)
})

test('act and decide are denied; locate needs an explicit Valen URL', () => {
  assert.equal(toolPolicy('skydive_act').allow, false)
  assert.equal(toolPolicy('skydive_decide').allow, false)
  assert.equal(toolPolicy('skydive_locate', { valen: false }).allow, false)
  assert.equal(toolPolicy('skydive_locate', { valen: true }).allow, true)
  assert.equal(toolPolicy('skydive_observe').allow, true)
  assert.equal(toolPolicy('skydive_verify').allow, true)
  assert.equal(toolPolicy('skydive_annotate').allow, true)
  assert.equal(toolPolicy('skydive_stop').allow, true)
})

test('hidden tools include act, decide, and locate without Valen', () => {
  assert.deepEqual(hiddenToolNames({ valen: false }), [
    'mcp__open-skydive__skydive_act',
    'mcp__open-skydive__skydive_decide',
    'mcp__open-skydive__skydive_locate',
  ])
  assert.deepEqual(hiddenToolNames({ valen: true }), [
    'mcp__open-skydive__skydive_act',
    'mcp__open-skydive__skydive_decide',
  ])
})

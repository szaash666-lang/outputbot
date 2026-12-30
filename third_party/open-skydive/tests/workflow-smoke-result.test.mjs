import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedWorkflowResult } from '../tools/workflow-smoke-result.mjs'

for (const op of ['workflowLastDraft', 'workflowSave', 'workflowList', 'workflowExport', 'workflowDelete']) {
  test(`desktop smoke reports ${op} IPC errors before checking the response`, () => {
    assert.throws(() => checkedWorkflowResult(op, { error: 'fixture: simulated permission failure' }), {
      message: op + ': fixture: simulated permission failure',
    })
  })
}

test('desktop smoke reports missing workflow result shapes with the operation', () => {
  for (const [op, answers] of [
    ['workflowLastDraft', [null, {}, { workflow: {} }, { workflow: { params: {} } }]],
    ['workflowSave', [undefined, {}, { id: '' }]],
    ['workflowList', [undefined, {}, [], [{}], [{ id: '' }]]],
    ['workflowExport', [null, {}, '']],
    ['workflowDelete', [null, {}, { removed: 'true' }]],
  ]) {
    for (const result of answers) {
      assert.throws(() => checkedWorkflowResult(op, result), { message: new RegExp('^' + op + ': ') })
    }
  }
})

test('desktop smoke keeps valid workflow data for the existing replay assertions', () => {
  for (const [op, result] of [
    ['workflowLastDraft', { workflow: { scope: 'canvas', params: [{}] } }],
    ['workflowSave', { id: 'wf-1' }],
    ['workflowList', [{ id: 'wf-1' }]],
    ['workflowExport', '{"workflows":[]}'],
    ['workflowDelete', { removed: true }],
    ['workflowDelete', { removed: false }],
  ]) {
    assert.equal(checkedWorkflowResult(op, result), result)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { openMac } from '../desktop/macos.mjs'
import { createMacInputVerifier } from '../desktop/ax-macos.mjs'
import { makeFakeAxApi } from '../tools/ax-test-helpers.mjs'

function fixture() {
  const area = { x: 0, y: 0, width: 600, height: 400 }
  const rect = { x: 20, y: 50, width: 500, height: 200 }
  const field = { AXRole: 'AXTextArea', AXFocused: true, window: 'win1', rect, AXValue: '' }
  const win = { id: 7, pid: 5000, rect: area, alpha: 1, layer: 0 }
  const windows = [win]
  const nodes = new Map([
    ['app', { AXFrontmost: true, parent: 'body' }],
    ['win1', { cgWinId: 7, rect: area }],
    ['body', field], ['title', { ...field }],
  ])
  const api = makeFakeAxApi({ windows, nodes })
  const copy = api.copyAttribute
  api.copyAttribute = (ref, name) => {
    if (name === 'AXFocusedUIElement') return copy(ref, 'AXParent')
    if (name === 'AXSelectedTextRange')
      return { err: 0, kind: 'range', location: field.caret ?? field.AXValue.length, length: field.selected ?? 0 }
    if (name === 'AXNumberOfCharacters') return { err: 0, kind: 'number', value: field.AXValue.length }
    return copy(ref, name)
  }
  api.canEditText = () => !field.readOnly
  api.selectionCount = () => field.selections ?? 1
  const verifier = createMacInputVerifier(() => api)
  const request = {
    window: { focusToken: 5000 }, scope: { shared: true, area, display: { id: 1 } },
    authorization: { granted: true, taskId: 'task', approvalId: 'review', scopeId: 'scope' },
    expectedText: '周六🚀出发',
  }
  return { verifier, request, field, api, nodes, windows }
}

test('Mac recovery binds the approved empty body and returns only code-point counts', () => {
  const { verifier, request, field, api, nodes } = fixture()
  const { status, token } = verifier.capture(request)
  assert.equal(status, 'captured')
  assert.equal(api.activeRefs, 1)
  const check = () => verifier.check({ ...request, token })
  assert.equal(check().status, 'unknown')
  field.AXValue = '周六🚀'
  nodes.get('title').AXValue = '手动更改'
  assert.deepEqual(check(), { status: 'prefix', prefixLength: 3 })
  field.AXValue = '周五🚀'
  assert.equal(check().status, 'unknown')
  field.AXValue = request.expectedText
  assert.deepEqual(check(), { status: 'complete' })
  verifier.release(token)
  assert.equal(check().status, 'unknown')
  assert.equal(api.activeRefs, 0)
  verifier.dispose()
})

test('Mac recovery fails closed before reading text when identity, permission or caret changes', () => {
  for (const change of [
    ({ request }) => { request.authorization.granted = false },
    ({ request }) => { request.authorization.approvalId = 'another' },
    ({ request }) => { request.authorization.taskId = 'another' },
    ({ request }) => { request.authorization.scopeId = 'another' },
    ({ request }) => { request.scope.shared = false },
    ({ request }) => { request.scope.display.id++ },
    ({ request }) => { request.scope.area.width = 1 },
    ({ request, field }) => { request.scope.panels = [field.rect] },
    ({ request }) => { request.signal = AbortSignal.abort() },
    ({ nodes }) => { nodes.get('app').AXFrontmost = false },
    ({ nodes }) => { nodes.get('app').parent = 'title' },
    ({ windows, nodes }) => { windows[0].id = nodes.get('win1').cgWinId = 8 },
    ({ windows }) => { windows.unshift({ ...windows[0], id: 9 }) },
    ({ field }) => { field.AXSubrole = 'AXSecureTextField' },
    ({ field }) => { field.AXProtectedContent = true },
    ({ field }) => { field.AXFocused = false },
    ({ field }) => { field.AXEnabled = false },
    ({ field }) => { field.readOnly = true },
    ({ field }) => { field.selected = 1 },
    ({ field }) => { field.selections = 2 },
    ({ field }) => { field.caret = 0 },
    ({ api }) => { api.isTrusted = () => false },
  ]) {
    const f = fixture()
    const { verifier, request, field, api } = f
    const { token } = verifier.capture(request)
    assert.ok(token)
    field.AXValue = '周六'
    change(f)
    assert.equal(verifier.check({ ...request, token }).status, 'unknown', String(change))
    assert.equal(api.reads.some(([, attr]) => attr === 'AXValue'), false, String(change))
    verifier.dispose()
    assert.equal(api.activeRefs, 0)
  }
})

test('Mac capture refuses a populated field and invalidates old approvals', () => {
  const { verifier, request, field, api } = fixture()
  const { token } = verifier.capture(request)
  field.AXValue = 'existing'
  assert.equal(verifier.capture(request).status, 'unknown')
  assert.equal(api.activeRefs, 0)
  field.AXValue = ''
  const current = verifier.capture(request)
  assert.ok(current.token)
  verifier.release(token)
  field.AXValue = '周'
  assert.equal(verifier.check({ ...request, token }).status, 'unknown')
  assert.equal(verifier.check({ ...request, token: current.token }).status, 'prefix')
  verifier.dispose()
  assert.equal(api.activeRefs, 0)
  assert.equal(verifier.capture(request).status, 'unknown')
})

test('Mac recovery inserts only the approved suffix into the pinned field without queued keys', async () => {
  const { verifier, request, field, api, nodes } = fixture()
  const suffix = '1234567890keep out of title'
  request.expectedText = '周🚀' + suffix
  const { token } = verifier.capture(request)
  field.AXValue = '周🚀'
  const interrupted = { token, focus: 5000, authorization: request.authorization }
  const signal = new AbortController().signal
  const insert = text => verifier.insertSuffix(interrupted, text, request.scope, signal)
  const driver = openMac({}, null, {
    foreground: () => 5000, counter: () => 0, pressed: () => false, screenLocked: () => false,
    unicode() { assert.fail('must not queue keyboard events') },
    close() {},
  })
  const writes = []
  api.insertAtSelection = (ref, value) => {
    nodes.get('app').parent = 'title'
    writes.push([ref.id, value])
    nodes.get(ref.id).AXValue += value
    return true
  }
  assert.throws(() => insert('wrong'), /输入位置已变化/)
  nodes.get('app').parent = 'title'
  assert.throws(() => insert(suffix), /输入位置已变化/)
  nodes.get('app').parent = 'body'
  await driver.type(suffix, signal, undefined, undefined, insert)
  assert.deepEqual(writes, [['body', suffix]])
  assert.equal(nodes.get('title').AXValue, '')
  assert.equal(field.AXValue, request.expectedText)
  nodes.get('app').parent = 'body'
  assert.throws(() => insert(suffix), /输入位置已变化/)
  field.AXValue = '周🚀'
  api.insertAtSelection = () => false
  await assert.rejects(driver.type(suffix, signal, undefined, undefined, insert), /无法补输/)
  driver.close()
  verifier.dispose()
  assert.equal(api.activeRefs, 0)
})

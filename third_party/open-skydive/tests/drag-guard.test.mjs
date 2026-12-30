import test from 'node:test'
import assert from 'node:assert/strict'
import { Session, repeatedDrag } from '../src/session.mjs'

const done = { name: 'done', text: '已画好' }
const D = (x = 479, y = 444, x2 = 458, y2 = 481) => ({ name: 'drag', x, y, x2, y2 })
const C = (x = 600, y = 700) => ({ name: 'click', x, y })

function harness(extra = {}, config = {}) {
  const actions = []
  const reviews = []
  const session = new Session({ perform: (a) => actions.push(a), ...extra }, () => {})
  session.config = { ...session.config, ...config }
  // approve each pending drag, like a person clicking the confirmation
  session.publish = (state) => {
    if (state.phase === 'review') {
      reviews.push(state.id)
      queueMicrotask(() => session.review(state.id, true))
    }
  }
  return { session, actions, reviews }
}

test('repeatedDrag: an identical drag within the last 24 actions is found; undo clears the flag', () => {
  // stroke 1 redrawn four steps later (clicks and other strokes in between)
  assert.equal(repeatedDrag([D(), C(), D(479, 444, 500, 481), C(), D(479, 565, 450, 660), C()], D()), 0)
  assert.equal(repeatedDrag([D(), { name: 'key', key: 'primary+z' }], D()), -1)
  assert.equal(repeatedDrag([D(), { name: 'key', key: 'delete' }], D()), -1)
  assert.equal(repeatedDrag([{ name: 'key', key: 'primary+z' }, D()], D()), 1)
  assert.equal(repeatedDrag([D()], D(479, 444, 500, 481)), -1)
  assert.equal(repeatedDrag([D()], D(470, 444, 458, 481)), -1)
  assert.equal(repeatedDrag([D()], C()), -1)
  assert.equal(repeatedDrag([D()], { name: 'drag', x: 479, y: 444 }), -1)
  assert.equal(repeatedDrag([], D()), -1)
  assert.equal(repeatedDrag([D(), ...Array.from({ length: 24 }, () => C())], D()), -1)
  assert.equal(repeatedDrag([D(), ...Array.from({ length: 23 }, () => C())], D()), 0)
})

test('an identical drag repeated later gets one validation round with feedback', async () => {
  const feedbacks = []
  const { session, actions } = harness(
    {
      async plan(task) {
        await task.observeAfterInput(async () => 'f' + task.history.length, String)
        if (task.validationFeedback) {
          feedbacks.push(task.validationFeedback)
          return [C(500, 300)]
        }
        if (task.history.length === 0) return [D(100, 100, 200, 200)]
        if (task.history.length === 1) return [C()]
        if (task.history.length === 2) return [D(100, 100, 200, 200)]
        return [done]
      },
    },
    { desktop: true, mode: 'vision', fastClicks: true, countdown: false, quick: false },
  )
  await session.submit('Draw a line twice')
  assert.equal(session.state.phase, 'done')
  assert.equal(feedbacks.length, 1)
  assert.match(feedbacks[0].reason, /exactly the same as the drag/)
  assert.equal(actions.filter((a) => a.name === 'drag').length, 1)
})

for (const localOcr of [false, true]) {
  test(localOcr ? 'local OCR can repeat a drag without a validation round' : 'identical drags in different apps are independent', async () => {
    const { session, actions } = harness({
      focusToken: () => !localOcr && actions.length >= 2 ? 'B' : 'A',
      async plan(task) {
        await task.observeAfterInput(async () => 'frame-' + actions.length, String)
        const next = [D(), C(), D(), done][actions.length]
        task.assertNextStep(next)
        return [next]
      },
    }, { desktop: true, mode: 'vision', localOcr, fastClicks: true, countdown: false, quick: false })
    await session.submit(localOcr ? 'Move the next item into place' : 'Adjust the slider in both apps')
    assert.equal(session.state.phase, 'done')
    assert.deepEqual(actions.map(a => a.name), ['drag', 'click', 'drag'])
  })
}

test('a repeated drag with a review reason still requires approval', async () => {
  let retries = 0
  const { session, actions, reviews } = harness({
    async plan(task) {
      await task.observeAfterInput(async () => 'frame-' + task.history.length, String)
      if (task.validationFeedback) {
        retries++
        return [{ ...D(), review: 'The first stroke is missing' }]
      }
      return [task.history.length < 2 ? D() : done]
    },
  }, { desktop: true, mode: 'vision', countdown: false, quick: false })
  await session.submit('Draw a line')
  assert.equal(session.state.phase, 'done')
  assert.equal(retries, 1)
  assert.deepEqual(actions.map(a => a.name), ['drag', 'drag'])
  assert.equal(new Set(reviews).size, 2)
})

test('a drag from the same start point as the previous drag with another end point still runs', async () => {
  const { session, actions } = harness(
    {
      async plan(task) {
        await task.observeAfterInput(async () => 'h' + task.history.length, String)
        if (task.history.length === 0) return [D(200, 300, 420, 300)]
        if (task.history.length === 1) return [D(200, 300, 900, 920)]
        return [done]
      },
    },
    { desktop: true, mode: 'vision', fastClicks: true, countdown: false, quick: false },
  )
  await session.submit('Draw two lines')
  assert.equal(session.state.phase, 'done')
  assert.equal(actions.filter((a) => a.name === 'drag').length, 2)
})

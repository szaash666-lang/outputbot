import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const han = /\p{Script=Han}/u

function element() {
  return {
    children: [],
    dataset: {},
    style: { setProperty() {} },
    attributes: {},
    textContent: '',
    hidden: false,
    setAttribute(name, value) {
      this.attributes[name] = value
    },
    addEventListener() {},
    append(...nodes) {
      this.children.push(...nodes)
    },
    prepend(...nodes) {
      this.children.unshift(...nodes)
    },
    replaceChildren(...nodes) {
      this.children = nodes
    },
  }
}

const visibleText = (node) =>
  node.hidden ? '' : [node.textContent, node.attributes['aria-label'], ...node.children.map(visibleText)].join(' ')

// The session describes each phase without knowing the interface language.
function sessionStates() {
  let clock = 0
  const activity = new Activity(() => (clock += 100))
  const state = (phase, text, kind, extra = {}) => {
    activity.change(phase, kind, { reason: extra.pauseReason, nextStep: extra.nextStep })
    return { phase, text, ...extra, progress: activity.snapshot({ text }) }
  }
  const states = [state('thinking', '正在观察'), state('review', '点击 1,2', 'click')]
  const step = activity.dispatch('click')
  states.push(state('running', '点击 1,2', 'click'))
  step.outcome = 'executed'
  states.push(state('paused', '已暂停', undefined, { pauseReason: 'takeover', nextStep: 'resume-or-stop' }))
  states.push(state('done', '已完成'), state('error', '目标已变化，请重新下令'))
  return states
}

// language.mjs reads the system language once, so each language needs its own process.
const inLanguage = (language, script) => {
  const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8', env: { ...process.env, PROGRESS_LANGUAGE: language }, cwd: new URL('.', import.meta.url),
  })
  assert.equal(stderr, '')
  return JSON.parse(stdout)
}

const cards = (language) => inLanguage(language, `
  Object.defineProperty(globalThis, 'navigator', { value: { language: process.env.PROGRESS_LANGUAGE } })
  const { mountProgressBubble, normalizeProgressState } = await import('../ui/progress-bubble.mjs')
  const { lang } = await import('../ui/language.mjs')
  const { Session } = await import('../src/session.mjs')
  const { Activity, TaskBudget } = await import('../src/activity.mjs')
  const element = ${element}
  const visibleText = ${visibleText}
  const sessionStates = ${sessionStates}
  const show = (state) => {
    const root = element()
    const card = mountProgressBubble(root, {
      document: { createElement: element }, locale: lang, liveTickMs: 0, onPause() {}, onResume() {},
    })
    card.update(state)
    return visibleText(root).replace(/\\s+/g, ' ')
  }
  const out = Object.fromEntries(sessionStates().map((state) => [state.phase, show(state)]))

  const states = []
  const session = new Session({ openAddress() {}, plan: () => [] }, (state) => states.push(state))
  Object.assign(session.config, { mode: 'vision', desktop: true, dryRun: true })
  await session.submit('open https://example.org')
  out.preview = show(states.at(-1))
  out.previewReceipt = normalizeProgressState(states.at(-1), { locale: lang }).receipt

  const activity = new Activity(() => 0)
  activity.budget = new TaskBudget({ unit: 'usd', limit: 200000 }, () => {})
  try { activity.budget.reserve(null) } catch {}
  activity.change('paused', undefined, { reason: 'budget' })
  out.budget = show({ phase: 'paused', text: '', progress: activity.snapshot({ text: '' }) })

  const receipt = (phase, text, extra) => normalizeProgressState({ phase, text, progress: {}, ...extra }, { locale: lang }).receipt
  out.answer = receipt('done', 'Copy')
  out.dryRunAnswer = receipt('done', 'Copy', { dryRun: true })
  out.plain = receipt('done', '已完成')
  out.withBudget = normalizeProgressState(
    { phase: 'done', text: '已完成 · 2/5 calls', progress: { budget: { summary: '2/5 calls' } } }, { locale: lang }).receipt
  console.log(JSON.stringify(out))
`)

const expected = {
  'pt-BR': {
    thinking: 'Observando e planejando…', review: 'Aguardando aprovação: clique…', running: 'Executando clique…',
    paused: 'Motivo da pausa: Você assumiu o controle Próxima etapa: Retome, corrija ou pare quando quiser',
    done: 'Concluído · não verificado', error: 'O alvo mudou. Dê a instrução de novo.',
    preview: 'Prévia concluída Prévia Fechar', budget: 'Orçamento sem estimativa ·', plain: 'Concluído',
  },
  'es-419': {
    thinking: 'Observando y planificando…', review: 'Esperando aprobar clic…', running: 'Ejecutando clic…',
    paused: 'Motivo de pausa: Control retomado Siguiente: Continúa, modifica o detén cuando quieras',
    done: 'Completado · sin verificar', error: 'El objetivo cambió. Vuelve a dar la instrucción.',
    preview: 'Vista previa lista Vista previa Cerrar', budget: 'Presupuesto sin estimación ·', plain: 'Completado',
  },
  'en-US': {
    thinking: 'Observing & planning…', review: 'Waiting to approve click…', running: 'Running click…',
    paused: 'Pause reason: Taken over by you Next: Resume, revise, or stop when ready',
    done: 'Done · unverified', error: 'The target changed. Give the instruction again.',
    preview: 'Preview complete Preview Close', budget: 'Budget no estimate ·', plain: 'Done',
  },
  'zh-CN': {
    thinking: '正在观察与规划…', review: '等待确认点击…', running: '正在点击…',
    paused: '暂停原因：已由你接管 下一步：准备好后可继续执行、修改或停止',
    done: '已执行 · 未核实', error: '目标已变化，请重新下令',
    preview: '预演完成 仅预演 收起', budget: '预算 无法估算 ·', plain: '已完成',
  },
}

for (const [language, { plain, ...texts }] of Object.entries(expected)) {
  test(`the progress card is written in ${language}`, () => {
    const card = cards(language)
    for (const [name, text] of Object.entries(texts)) {
      assert.ok(card[name].includes(text), `${name}: ${card[name]}`)
      if (language !== 'zh-CN') assert.doesNotMatch(card[name], han, name)
    }
    assert.equal(card.previewReceipt.mode, 'receipt')
    assert.equal(card.previewReceipt.copyable, false)
    assert.equal(card.answer.answerText, 'Copy')
    assert.equal(card.dryRunAnswer.answerText, 'Copy')
    assert.equal(card.plain.mode, 'receipt')
    assert.equal(card.plain.shortText, plain)
    assert.equal(card.withBudget.shortText, plain)
    assert.equal(card.withBudget.copyable, false)
  })
}

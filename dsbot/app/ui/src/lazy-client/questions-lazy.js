import { probeQuestion } from '../../../../../packages/plugin/ds-bot/src/client/request-registry.js'
import { createChunkLoader, createLazyGate, createLazyPass } from '../retryable-lazy.js'

const loadMod = createChunkLoader(
  () => import('../../../../../packages/plugin/ds-bot/src/client/questions.js'),
  /\/questions(?:-[^/?#]+)?\.js(?:$|[?#])/i,
)

export const AskUserCell = createLazyPass(loadMod, 'AskUserCell')
export const SettledQuestion = createLazyPass(loadMod, 'SettledQuestion')
export const QuestionTail = createLazyGate(loadMod, 'QuestionTail', ({ ctx }) => ctx.use.roster(v => probeQuestion(v, ctx.sessionId)))

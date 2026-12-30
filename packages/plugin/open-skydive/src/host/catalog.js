// Model-facing Open Skydive MCP tools and the observation-only policy DS Bot applies.
export const SERVER_NAME = 'open-skydive'
export const TOOL_PREFIX = `mcp__${SERVER_NAME}__`

export const ALLOWED_TOOLS = Object.freeze([
  'skydive_observe',
  'skydive_locate',
  'skydive_verify',
  'skydive_annotate',
  'skydive_stop',
])

export const DENIED_TOOLS = Object.freeze([
  'skydive_act',
  'skydive_decide',
])

export const VIEW_LEVELS = Object.freeze(['view', 'background', 'foreground', 'full'])

export function publicToolName(rawName) {
  return `${TOOL_PREFIX}${rawName}`
}

export function rawToolName(name) {
  if (typeof name !== 'string' || !name.startsWith(TOOL_PREFIX)) return undefined
  return name.slice(TOOL_PREFIX.length)
}

export function isSkydiveTool(name) {
  return rawToolName(name) !== undefined
}

export function valenConfigured(env = process.env) {
  return typeof env?.VALEN_API_URL === 'string' && env.VALEN_API_URL.trim() !== ''
}

export function toolPolicy(rawName, { valen = valenConfigured() } = {}) {
  if (rawName === 'skydive_act') {
    return { allow: false, reason: 'Open Skydive cannot click or type. Use Computer Use tools for desktop actions.' }
  }
  if (rawName === 'skydive_decide') {
    return { allow: false, reason: 'Open Skydive decide is disabled. Observe with OCR, then use Computer Use tools.' }
  }
  if (rawName === 'skydive_locate' && !valen) {
    return { allow: false, reason: 'Open Skydive locate needs an explicit VALEN_API_URL. Use skydive_observe with include_ocr instead.' }
  }
  if (ALLOWED_TOOLS.includes(rawName)) return { allow: true }
  return { allow: false, reason: `Open Skydive tool ${rawName} is not enabled.` }
}

export function hiddenToolNames({ valen = valenConfigured() } = {}) {
  const hidden = DENIED_TOOLS.map(publicToolName)
  if (!valen) hidden.push(publicToolName('skydive_locate'))
  return hidden
}

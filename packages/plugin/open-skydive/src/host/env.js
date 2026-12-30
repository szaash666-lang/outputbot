// Child processes inherit a scrubbed environment: host API keys stay out, and
// only the Open Skydive bridge, OCR, and an explicit Valen URL are added.
const DROP_EXACT = new Set([
  'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'XAI_API_KEY',
  'DEEPSEEK_API_KEY', 'AUTH_TOKEN', 'VALEN_API_KEY', 'ELECTRON_RUN_AS_NODE',
])
const DROP_PREFIX = ['DS_BOT_', 'DSH_', 'ANTIGRAVITY_', 'AGY_', 'DEEPSEEK_']

export function scrubEnv(source = process.env) {
  const env = {}
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value === undefined) continue
    const upper = key.toUpperCase()
    if (DROP_EXACT.has(upper)) continue
    if (DROP_PREFIX.some(prefix => upper.startsWith(prefix))) continue
    env[key] = String(value)
  }
  return env
}

export function sidecarEnv({
  source = process.env,
  port,
  token,
  ocrLang,
  valenUrl,
  valenModel,
} = {}) {
  const env = scrubEnv(source)
  env.SKYDIVE_MCP_PORT = String(port)
  env.SKYDIVE_MCP_TOKEN = String(token)
  env.SKYDIVE_MCP_BRIDGE_ONLY = '1'
  if (ocrLang) env.SKYDIVE_OCR_LANG = String(ocrLang)
  if (valenUrl) env.VALEN_API_URL = String(valenUrl)
  if (valenModel) env.VALEN_MODEL = String(valenModel)
  delete env.SKYDIVE_MCP_DIR
  return env
}

export function envHasSecrets(env) {
  return Object.keys(env ?? {}).some((key) => {
    const upper = key.toUpperCase()
    return DROP_EXACT.has(upper) || DROP_PREFIX.some(prefix => upper.startsWith(prefix))
  })
}

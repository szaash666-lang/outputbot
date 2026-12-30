// Register the Open Skydive observation plugin with DS Bot and mount its MCP tools.
import { hiddenToolNames, SERVER_NAME, TOOL_PREFIX, valenConfigured } from './catalog.js'
import { decideSkydiveCall } from './gate.js'
import { startSidecar } from './sidecar.js'

export const SYSTEM_PROMPT = [
  'Open Skydive supplies screen observation, OCR, verification, and annotations.',
  'Call skydive_observe with include_ocr when you need on-screen text.',
  'Use Computer Use tools for every click, type, scroll, and drag.',
  'Do not call skydive_act or skydive_decide.',
].join(' ')

async function loadMcpPlugin(ctx) {
  const loader = ctx.get?.('loader')
  if (typeof loader?.import === 'function') {
    const exports = await loader.import('@deepseek-ai/dsh-mcp-client')
    return loader.unwrapExports?.(exports) ?? exports
  }
  return import('@deepseek-ai/dsh-mcp-client')
}

function hideDeniedTools(ctx, valen) {
  const hidden = new Set(hiddenToolNames({ valen }))
  if (typeof ctx.on !== 'function') return () => {}
  return ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const assembled = await next()
    if (!Array.isArray(assembled?.tools)) return assembled
    return {
      ...assembled,
      tools: assembled.tools.filter(tool => !hidden.has(tool.name)),
    }
  })
}

function installGate(ctx, rt, valen) {
  if (typeof ctx.on !== 'function') return () => {}
  return ctx.on('tools/pre-execute', async function openSkydiveGate(exec, next) {
    const decision = decideSkydiveCall({
      name: exec.name,
      args: exec.arguments,
      botId: rt?.selfOf?.(exec.agent?.id) ?? rt?.botOf?.(exec.agent?.id)?.id,
      botName: rt?.botOf?.(rt?.selfOf?.(exec.agent?.id))?.name,
      rt,
      valen,
    })
    if (decision.pass) return next()
    if (!decision.allow) return { kind: 'deny', reason: decision.reason }
    return next()
  })
}

export async function mountOpenSkydive(host, config = {}) {
  const valen = valenConfigured({ VALEN_API_URL: config.valenUrl || process.env.VALEN_API_URL })
  const sidecar = await startSidecar({ config })
  let fiber
  try {
    const mcpPlugin = await loadMcpPlugin(host.ctx)
    fiber = host.ctx.plugin(mcpPlugin, {
      serverName: SERVER_NAME,
      transport: 'stdio',
      command: sidecar.mcp.command,
      args: sidecar.mcp.args,
      env: sidecar.env,
      failOnStartupError: true,
    })
    if (typeof fiber?.await === 'function') await fiber.await()
  } catch (error) {
    await sidecar.stop()
    throw error
  }

  const disposeGate = installGate(host.ctx, host.rt, valen)
  const disposeHide = hideDeniedTools(host.ctx, valen)
  host.addSystemPrompt(SYSTEM_PROMPT)
  host.onDispose(async () => {
    try { disposeGate?.() } catch { /* listener already gone */ }
    try { disposeHide?.() } catch { /* listener already gone */ }
    try { await fiber?.dispose?.() } catch { /* MCP already stopped */ }
    await sidecar.stop()
  })
  return {
    sidecar,
    systemPrompt: SYSTEM_PROMPT,
    async dispose() {
      try { await fiber?.dispose?.() } catch { /* MCP already stopped */ }
      await sidecar.stop()
    },
  }
}

export function apply(ctx, config = {}) {
  const plugins = ctx.dsBotPlugins ?? ctx.get?.('dsBotPlugins')
  if (!plugins || typeof plugins.registerPlugin !== 'function') {
    throw new Error('Open Skydive plugin requires DS Bot (dsBotPlugins).')
  }
  const dispose = plugins.registerPlugin({
    id: 'open-skydive',
    name: 'Open Skydive',
    description: 'Observe the screen with OCR, verify outcomes, and draw annotations. Clicks stay on Computer Use.',
    version: '0.1.0',
    category: 'tools',
    toolPrefixes: [TOOL_PREFIX],
    supportsPerBot: true,
    packageName: 'open-skydive-plugin',
    mount: host => mountOpenSkydive(host, config),
  })
  ctx.effect?.(() => dispose)
  return dispose
}

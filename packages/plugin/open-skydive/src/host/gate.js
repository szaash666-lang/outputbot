// Observation tools follow Computer Use: the global switch, the Bot view level,
// and user takeover. Clicks stay on the existing Computer Use provider.
import { isSkydiveTool, rawToolName, toolPolicy, VIEW_LEVELS } from './catalog.js'

export function computerSnapshot(rt) {
  const view = rt?.computerView?.() ?? { enabled: false, bots: {} }
  const live = rt?.computerLive?.() ?? { bots: {} }
  return { view, live }
}

export function botLevel(view, botId) {
  const level = view?.bots?.[botId]?.level
  return typeof level === 'string' ? level : 'off'
}

export function decideSkydiveCall({
  name,
  args,
  botId,
  botName,
  rt,
  valen,
} = {}) {
  if (!isSkydiveTool(name)) return { allow: true, pass: true }
  const raw = rawToolName(name)
  const policy = toolPolicy(raw, { valen })
  if (!policy.allow) return { allow: false, reason: policy.reason }

  const { view, live } = computerSnapshot(rt)
  if (view.enabled !== true) {
    return { allow: false, reason: 'Computer use is off. The user can turn it on in Settings → Computer use.' }
  }
  if (!botId) {
    return { allow: false, reason: 'Only Bots on the team can observe the screen with Open Skydive.' }
  }
  const level = botLevel(view, botId)
  if (!VIEW_LEVELS.includes(level)) {
    const label = botName || 'This Bot'
    return { allow: false, reason: `${label} is set to "${level}" for computer use, so it cannot observe the screen.` }
  }
  if (live?.bots?.[botId]?.state === 'user') {
    return { allow: false, reason: `The user is operating the computer for ${botName || 'this Bot'}. Wait until they hand it back.` }
  }
  if (raw === 'skydive_act' && args?.live === true) {
    return { allow: false, reason: 'Open Skydive cannot click or type. Use Computer Use tools for desktop actions.' }
  }
  return { allow: true }
}

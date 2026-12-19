// Built-in TikTok connector supporting the two official TikTok API surfaces:
//   1. TikTok for Developers (`mode: 'developer'`) — Login Kit desktop PKCE,
//      Content Posting API direct post and draft upload from a local video
//      file, post status, Display API video list and user profile.
//   2. TikTok API for Business (`mode: 'business'`) — Accounts API publishing,
//      comments read/reply, and Business Messaging read/send.
import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { output } from '../../tools.js'
import { preferredCallbackLang, sendOAuthCallbackPage } from '../../oauth-callback-page.js'
import { approvedRealDirectory, rootedAccessPath } from '../../safe-file.js'
import { within } from '../../folders.js'
import { cleanLocalTarget } from '../../local-targets.js'
import {
  BIZ_CONSOLE_URL,
  DEV_CONSOLE_URL,
  TIKTOK_BIZ_ACCESS_SECRET,
  TIKTOK_BIZ_CLIENT_SECRET,
  TIKTOK_BIZ_REFRESH_SECRET,
  TIKTOK_BIZ_SCOPES,
  TIKTOK_DEV_ACCESS_SECRET,
  TIKTOK_DEV_CLIENT_SECRET,
  TIKTOK_DEV_OAUTH_CALLBACK_PORT,
  TIKTOK_DEV_REFRESH_SECRET,
  TIKTOK_DEV_SCOPES,
  buildBizAuthorizeUrl,
  buildDevAuthorizeUrl,
  createComment,
  createDevPkcePair,
  exchangeBizAuthCode,
  exchangeDevAuthCode,
  fetchBizPublishStatus,
  fetchDevPublishStatus,
  getBizProfile,
  getBizTokenInfo,
  getDevUserInfo,
  initDevDraftUpload,
  initDevVideoPublish,
  listBizVideos,
  listCommentReplies,
  listComments,
  listConversations,
  listDevVideos,
  listMessages,
  planVideoChunks,
  publishBusinessVideo,
  queryCreatorInfo,
  refreshBizToken,
  refreshDevToken,
  replyComment,
  revokeBizToken,
  revokeDevToken,
  sendMessage,
  uploadVideoFile,
  validateBizClientId,
  validateBizRedirectUri,
  validateDevClientKey,
  validateMessageText,
  verifyDevToken,
} from './api.js'

const MAX_CONCURRENT_QUERIES = 3
const OAUTH_PENDING_TIMEOUT_MS = 10 * 60_000
const REFRESH_SKEW_MS = 60_000
const MAX_VIDEO_FILE_BYTES = 4 * 1024 * 1024 * 1024
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm'])
const PRIVACY_LABELS = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends who follow each other',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
}
const PRIVACY_PLACEHOLDER = 'Select a privacy level (required)'
const PRIVACY_BY_LABEL = new Map(Object.entries(PRIVACY_LABELS).map(([level, label]) => [label.toLowerCase(), level]))

function stringOrEmpty(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function timingSafeTextEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function resolveCallbackPort(config) {
  if (Number.isInteger(config?.oauthCallbackPort) && config.oauthCallbackPort >= 0 && config.oauthCallbackPort <= 65535) return config.oauthCallbackPort
  const raw = process.env.DS_BOT_TIKTOK_OAUTH_CALLBACK_PORT
  if (raw !== undefined && /^\d+$/.test(raw.trim())) {
    const parsed = Number(raw.trim())
    if (parsed >= 0 && parsed <= 65535) return parsed
  }
  return TIKTOK_DEV_OAUTH_CALLBACK_PORT
}

function formatDate(raw) {
  if (raw === undefined || raw === null || raw === '') return ''
  const numeric = Number(raw)
  const ms = Number.isFinite(numeric) && numeric > 0 ? (numeric < 1e12 ? numeric * 1000 : numeric) : Date.parse(String(raw))
  if (!Number.isFinite(ms)) return String(raw)
  try {
    return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
  } catch {
    return String(raw)
  }
}

function privacyLevelOf(raw) {
  const value = String(raw ?? '').trim()
  if (value === '' || value === PRIVACY_PLACEHOLDER) return ''
  const upper = value.toUpperCase()
  if (Object.hasOwn(PRIVACY_LABELS, upper)) return upper
  return PRIVACY_BY_LABEL.get(value.toLowerCase()) ?? ''
}

export function install(rt, host) {
  const { state } = rt
  const config = rt.config?.tiktok ?? {}
  const fetchImpl = config.fetch
  const devApiBase = config.devApiBase
  const bizApiBase = config.bizApiBase
  const maxConcurrent = Number.isInteger(config.maxConcurrent) && config.maxConcurrent > 0
    ? config.maxConcurrent
    : MAX_CONCURRENT_QUERIES
  const callbackPortConfig = resolveCallbackPort(config)

  let disposed = false
  let lifecycleEpoch = 0
  let setupEpoch = 0
  let disposeController = new AbortController()
  let setupError = null
  let activeSetup = null
  let tokenFailedMode = null
  let authError = null
  let refreshInFlight = null
  let refreshInFlightEpoch = -1
  let activeQueries = 0
  const waiters = []
  const activeRuns = new Set()
  const mountedTools = new Set()
  const closingServers = new Map()

  const saved = () => state.connectors?.tiktok
  const isEnabled = () => saved()?.enabled === true
  const modeOf = () => {
    const raw = saved()?.mode
    return raw === 'business' ? 'business' : 'developer'
  }
  const isReadOnlyMode = () => saved()?.readOnly === true
  const readSecret = (name) => host.secrets?.value?.(name)?.trim?.() || null
  const readDevClientKey = () => {
    const raw = config.devClientKey ?? process.env.DS_BOT_TIKTOK_DEV_CLIENT_KEY ?? saved()?.clientKey
    return typeof raw === 'string' ? raw.trim() : ''
  }
  const readBizClientId = () => {
    const raw = config.bizClientId ?? process.env.DS_BOT_TIKTOK_BIZ_CLIENT_ID ?? saved()?.clientId
    return typeof raw === 'string' ? raw.trim() : ''
  }
  const readDevClientSecret = () => readSecret(TIKTOK_DEV_CLIENT_SECRET)
  const readBizClientSecret = () => readSecret(TIKTOK_BIZ_CLIENT_SECRET)
  const readDevAccessToken = () => readSecret(TIKTOK_DEV_ACCESS_SECRET)
  const readDevRefreshToken = () => readSecret(TIKTOK_DEV_REFRESH_SECRET)
  const readBizAccessToken = () => readSecret(TIKTOK_BIZ_ACCESS_SECRET)
  const readBizRefreshToken = () => readSecret(TIKTOK_BIZ_REFRESH_SECRET)
  const readAccessTokenOf = (mode) => mode === 'business' ? readBizAccessToken() : readDevAccessToken()
  const scopesOf = () => {
    const raw = saved()?.scopes
    return Array.isArray(raw) && raw.length > 0 ? raw : (modeOf() === 'business' ? [...TIKTOK_BIZ_SCOPES] : [...TIKTOK_DEV_SCOPES])
  }
  const businessIdOf = () => stringOrEmpty(saved()?.businessId) || stringOrEmpty(saved()?.openId)

  const closeServerSafe = (server, { force = false } = {}) => {
    if (!server) return Promise.resolve()
    const existing = closingServers.get(server)
    if (existing) {
      if (force) {
        try { server.closeIdleConnections?.() } catch {}
        try { server.closeAllConnections?.() } catch {}
      }
      return existing
    }
    const promise = new Promise((resolveClose) => {
      try {
        server.close(() => resolveClose())
        try { server.closeIdleConnections?.() } catch {}
        if (force) {
          try { server.closeAllConnections?.() } catch {}
        }
      } catch {
        resolveClose()
      }
    }).finally(() => { closingServers.delete(server) })
    closingServers.set(server, promise)
    return promise
  }

  const drainClosingServers = async ({ force = false } = {}) => {
    if (closingServers.size === 0) return
    if (force) {
      for (const server of closingServers.keys()) {
        try { server.closeIdleConnections?.() } catch {}
        try { server.closeAllConnections?.() } catch {}
      }
    }
    await Promise.allSettled(closingServers.values())
  }

  const abortSetup = ({ force = false } = {}) => {
    setupEpoch += 1
    const current = activeSetup
    activeSetup = null
    if (current) {
      if (current.timer) clearTimeout(current.timer)
      try { current.controller?.abort(new Error('TikTok connector setup was canceled.')) } catch {}
      if (current.server) void closeServerSafe(current.server, { force })
    }
  }

  const track = (promise) => {
    const p = Promise.resolve(promise)
    activeRuns.add(p)
    const done = () => activeRuns.delete(p)
    p.then(done, done)
    return p
  }

  async function acquireSlot(signal) {
    if (signal?.aborted) throw Object.assign(new Error('TikTok query was canceled.'), { code: 'tiktok/aborted' })
    if (activeQueries < maxConcurrent) {
      activeQueries += 1
      return
    }
    await new Promise((resolveSlot, rejectSlot) => {
      const onAbort = () => {
        const index = waiters.indexOf(entry)
        if (index >= 0) waiters.splice(index, 1)
        rejectSlot(Object.assign(new Error('TikTok query was canceled.'), { code: 'tiktok/aborted' }))
      }
      const entry = {
        resolve: () => {
          signal?.removeEventListener('abort', onAbort)
          activeQueries += 1
          resolveSlot()
        },
      }
      if (signal?.aborted) return onAbort()
      signal?.addEventListener('abort', onAbort, { once: true })
      waiters.push(entry)
    })
  }

  function releaseSlot() {
    activeQueries = Math.max(0, activeQueries - 1)
    const next = waiters.shift()
    if (next) next.resolve()
  }

  function currentState() {
    if (activeSetup !== null) return { state: 'connecting' }
    if (!isEnabled()) {
      if (setupError !== null) return { state: 'error', error: setupError }
      return { state: 'off' }
    }
    const mode = modeOf()
    const access = readAccessTokenOf(mode)
    const refresh = mode === 'business' ? readBizRefreshToken() : readDevRefreshToken()
    if (tokenFailedMode === mode) {
      return { state: 'needs-sign-in', error: authError || 'TikTok sign-in session expired or is missing. Sign in again.' }
    }
    if (!access && !refresh) {
      return { state: 'needs-sign-in', error: 'TikTok sign-in session expired or is missing. Sign in again to reconnect TikTok.' }
    }
    return { state: 'ready' }
  }

  const isReady = () => currentState().state === 'ready'

  async function savePatch(patch) {
    if (rt.readOnly() !== undefined) throw new Error(rt.readOnly())
    const next = { ...state.connectors?.tiktok, ...patch }
    for (const [key, value] of Object.entries(next)) {
      if (value === undefined) delete next[key]
    }
    state.connectors = { ...state.connectors, tiktok: next }
    await rt.save()
  }

  async function writeSecret(name, value, purpose) {
    if (typeof host.secrets?.writeSecret !== 'function') throw new Error('Secret storage is unavailable.')
    await host.secrets.writeSecret(name, value, purpose)
  }

  async function deleteSecret(name) {
    if (host.secrets?.value?.(name) !== undefined) await host.secrets.deleteSecret?.(name).catch(() => {})
  }

  async function clearDeveloperSecrets() {
    await Promise.all([
      deleteSecret(TIKTOK_DEV_ACCESS_SECRET),
      deleteSecret(TIKTOK_DEV_REFRESH_SECRET),
      deleteSecret(TIKTOK_DEV_CLIENT_SECRET),
    ])
  }

  async function clearBusinessSecrets() {
    await Promise.all([
      deleteSecret(TIKTOK_BIZ_ACCESS_SECRET),
      deleteSecret(TIKTOK_BIZ_REFRESH_SECRET),
      deleteSecret(TIKTOK_BIZ_CLIENT_SECRET),
    ])
  }

  async function resolveAccessToken(mode, { forceRefresh = false } = {}) {
    await host.secrets?.load?.()
    const myLifecycle = lifecycleEpoch
    const accessName = mode === 'business' ? TIKTOK_BIZ_ACCESS_SECRET : TIKTOK_DEV_ACCESS_SECRET
    const refreshName = mode === 'business' ? TIKTOK_BIZ_REFRESH_SECRET : TIKTOK_DEV_REFRESH_SECRET
    const access = readSecret(accessName)
    const refresh = readSecret(refreshName)
    const expiresAt = Number(saved()?.tokenExpiresAt ?? 0)
    const needsRefresh = forceRefresh || !access || (Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt - Date.now() <= REFRESH_SKEW_MS)

    if (!needsRefresh && access) return access
    if (!refresh) {
      if (!forceRefresh && access) return access
      if (!disposed && myLifecycle === lifecycleEpoch && isEnabled() && modeOf() === mode) {
        tokenFailedMode = mode
        authError = 'TikTok sign-in session expired. Sign in again.'
        syncTools()
        rt.notifyLive?.()
      }
      throw Object.assign(new Error('TikTok sign-in session expired. Sign in again.'), { code: 'tiktok/needs-sign-in' })
    }
    if (rt.readOnly() !== undefined) {
      if (!forceRefresh && access) return access
      throw Object.assign(new Error('TikTok access token expired in a read-only window; open the main window to refresh.'), { code: 'tiktok/failed' })
    }
    if (refreshInFlight && refreshInFlightEpoch === myLifecycle) return refreshInFlight
    const task = (async () => {
      try {
        let refreshed
        if (mode === 'business') {
          const clientId = readBizClientId()
          const clientSecret = readBizClientSecret()
          if (!clientId || !clientSecret) throw Object.assign(new Error('TikTok App ID or Client Secret is missing. Sign in again.'), { code: 'tiktok/needs-sign-in' })
          refreshed = await track(refreshBizToken({
            refreshToken: refresh,
            clientId,
            clientSecret,
            redirectUri: saved()?.redirectUri || undefined,
            apiBase: bizApiBase,
            fetchImpl,
            signal: disposeController.signal,
          }))
        } else {
          const clientKey = readDevClientKey()
          const clientSecret = readDevClientSecret()
          if (!clientKey || !clientSecret) throw Object.assign(new Error('TikTok Client Key or Client Secret is missing. Sign in again.'), { code: 'tiktok/needs-sign-in' })
          refreshed = await track(refreshDevToken({
            refreshToken: refresh,
            clientKey,
            clientSecret,
            apiBase: devApiBase,
            fetchImpl,
            signal: disposeController.signal,
          }))
        }
        if (disposed || myLifecycle !== lifecycleEpoch || !isEnabled() || modeOf() !== mode) {
          throw Object.assign(new Error('TikTok connector session changed during token refresh.'), { code: 'tiktok/aborted' })
        }
        await writeSecret(accessName, refreshed.accessToken, `TikTok ${mode} access token`)
        if (refreshed.refreshToken) await writeSecret(refreshName, refreshed.refreshToken, `TikTok ${mode} refresh token`)
        const nextScopes = refreshed.scopes.length > 0 ? refreshed.scopes : saved()?.scopes
        await savePatch({
          tokenExpiresAt: refreshed.expiresAt,
          ...(nextScopes ? { scopes: nextScopes } : {}),
        })
        tokenFailedMode = null
        authError = null
        syncTools()
        rt.notifyLive?.()
        return refreshed.accessToken
      } catch (error) {
        if (error?.code === 'tiktok/needs-sign-in' && !disposed && myLifecycle === lifecycleEpoch && isEnabled() && modeOf() === mode) {
          tokenFailedMode = mode
          authError = error.message
          syncTools()
          rt.notifyLive?.()
        }
        if (error && error.code === undefined) error.code = 'tiktok/needs-sign-in'
        throw error
      }
    })().finally(() => {
      if (refreshInFlight === task) {
        refreshInFlight = null
        refreshInFlightEpoch = -1
      }
    })
    refreshInFlight = task
    refreshInFlightEpoch = myLifecycle
    return task
  }

  async function finishDeveloperConnect({ mode, clientKey, clientSecret, code, codeVerifier, redirectUri, myLifecycle }) {
    const tokens = await track(exchangeDevAuthCode({
      code,
      codeVerifier,
      clientKey,
      clientSecret,
      redirectUri,
      apiBase: devApiBase,
      fetchImpl,
      signal: disposeController.signal,
    }))
    if (disposed || myLifecycle !== lifecycleEpoch) throw Object.assign(new Error('TikTok sign-in was canceled.'), { code: 'tiktok/aborted' })
    const user = await track(verifyDevToken({ token: tokens.accessToken, apiBase: devApiBase, fetchImpl, signal: disposeController.signal }))
    if (disposed || myLifecycle !== lifecycleEpoch) throw Object.assign(new Error('TikTok sign-in was canceled.'), { code: 'tiktok/aborted' })
    await writeSecret(TIKTOK_DEV_ACCESS_SECRET, tokens.accessToken, 'TikTok Developer access token')
    if (tokens.refreshToken) await writeSecret(TIKTOK_DEV_REFRESH_SECRET, tokens.refreshToken, 'TikTok Developer refresh token')
    else await deleteSecret(TIKTOK_DEV_REFRESH_SECRET)
    await writeSecret(TIKTOK_DEV_CLIENT_SECRET, clientSecret, 'TikTok Developer client secret')
    await clearBusinessSecrets()
    abortSetup({ force: false })
    setupError = null
    tokenFailedMode = null
    authError = null
    const scopes = tokens.scopes.length > 0 ? tokens.scopes : [...TIKTOK_DEV_SCOPES]
    await savePatch({
      enabled: true,
      mode,
      clientKey,
      redirectUri,
      openId: tokens.openId ?? user.openId ?? undefined,
      account: user.account ?? (user.openId ? `TikTok ${user.openId}` : 'TikTok Account'),
      scopes,
      tokenExpiresAt: tokens.expiresAt,
      readOnly: saved()?.readOnly === true,
      connectedAt: Date.now(),
      businessId: undefined,
    })
    if (disposed || myLifecycle !== lifecycleEpoch) return
    syncTools()
    rt.notifyLive?.()
    if (!disposed && isReady() && rt.readOnly?.() === undefined) await host.settleRequests?.('tiktok')
  }

  async function finishBusinessConnect({ mode, clientId, clientSecret, code, redirectUri, myLifecycle }) {
    const tokens = await track(exchangeBizAuthCode({
      authCode: code,
      clientId,
      clientSecret,
      redirectUri,
      apiBase: bizApiBase,
      fetchImpl,
      signal: disposeController.signal,
    }))
    if (disposed || myLifecycle !== lifecycleEpoch) throw Object.assign(new Error('TikTok sign-in was canceled.'), { code: 'tiktok/aborted' })
    const info = await track(getBizTokenInfo({
      appId: clientId,
      accessToken: tokens.accessToken,
      apiBase: bizApiBase,
      fetchImpl,
      signal: disposeController.signal,
    })).catch(() => ({ openId: '', creatorId: '', businessId: '', scopes: [] }))
    const businessId = info.businessId || tokens.openId || ''
    let account = 'TikTok Business'
    if (businessId) {
      const profile = await track(getBizProfile({
        token: tokens.accessToken,
        businessId,
        apiBase: bizApiBase,
        fetchImpl,
        signal: disposeController.signal,
      })).catch(() => ({}))
      if (profile.displayName) account = profile.displayName
    }
    if (disposed || myLifecycle !== lifecycleEpoch) throw Object.assign(new Error('TikTok sign-in was canceled.'), { code: 'tiktok/aborted' })
    await writeSecret(TIKTOK_BIZ_ACCESS_SECRET, tokens.accessToken, 'TikTok Business access token')
    if (tokens.refreshToken) await writeSecret(TIKTOK_BIZ_REFRESH_SECRET, tokens.refreshToken, 'TikTok Business refresh token')
    else await deleteSecret(TIKTOK_BIZ_REFRESH_SECRET)
    await writeSecret(TIKTOK_BIZ_CLIENT_SECRET, clientSecret, 'TikTok Business client secret')
    await clearDeveloperSecrets()
    abortSetup({ force: false })
    setupError = null
    tokenFailedMode = null
    authError = null
    const scopes = info.scopes.length > 0 ? info.scopes : (tokens.scopes.length > 0 ? tokens.scopes : [...TIKTOK_BIZ_SCOPES])
    await savePatch({
      enabled: true,
      mode,
      clientId,
      redirectUri,
      openId: tokens.openId ?? (info.openId || undefined),
      businessId: businessId || undefined,
      account,
      scopes,
      tokenExpiresAt: tokens.expiresAt,
      readOnly: saved()?.readOnly === true,
      connectedAt: Date.now(),
    })
    if (disposed || myLifecycle !== lifecycleEpoch) return
    syncTools()
    rt.notifyLive?.()
    if (!disposed && isReady() && rt.readOnly?.() === undefined) await host.settleRequests?.('tiktok')
  }

  async function completeOAuthExchange(pending, code) {
    if (pending.exchanging) throw Object.assign(new Error('TikTok sign-in is already completing.'), { code: 'tiktok/duplicate-exchange' })
    pending.exchanging = true
    const myLifecycle = pending.myLifecycle
    const mySetupId = pending.id
    try {
      if (pending.mode === 'business') {
        await finishBusinessConnect({
          mode: 'business',
          clientId: pending.clientId,
          clientSecret: pending.clientSecret,
          code,
          redirectUri: pending.redirectUri,
          myLifecycle,
        })
      } else {
        await finishDeveloperConnect({
          mode: 'developer',
          clientKey: pending.clientKey,
          clientSecret: pending.clientSecret,
          code,
          codeVerifier: pending.codeVerifier,
          redirectUri: pending.redirectUri,
          myLifecycle,
        })
      }
      if (activeSetup?.id === mySetupId) activeSetup = null
    } catch (error) {
      pending.exchanging = false
      if (activeSetup?.id === mySetupId) {
        abortSetup({ force: false })
        setupError = error?.message || 'Could not finish TikTok sign-in.'
        rt.notifyLive?.()
      }
      throw error
    }
  }

  async function completeDevCallback(setupId, code, stateParam) {
    const current = activeSetup
    if (!current || current.id !== setupId || current.mode !== 'developer') return { ok: false, status: 410, error: 'Sign-in expired' }
    if (!timingSafeTextEqual(stateParam, current.stateParam)) return { ok: false, status: 400, error: 'State mismatch' }
    try {
      await completeOAuthExchange(current, code)
      return { ok: true }
    } catch (error) {
      return { ok: false, status: 500, error: error?.message || 'TikTok sign-in failed.' }
    }
  }

  async function startDeveloperFlow({ clientKey, clientSecret, myLifecycle, settings }) {
    abortSetup({ force: true })
    await drainClosingServers({ force: true })
    setupError = null
    const setupId = ++setupEpoch
    const stateParam = randomBytes(24).toString('base64url')
    const { verifier, challenge } = createDevPkcePair()
    let boundPort = callbackPortConfig
    const server = createServer((req, res) => {
      const lang = preferredCallbackLang(req.headers['accept-language'])
      const zh = lang === 'zh'
      const reply = (statusCode, title, body, ok) => {
        sendOAuthCallbackPage(res, { status: statusCode, ok, title, body, lang, closeConnection: true })
      }
      if (req.method !== 'GET') {
        reply(405, zh ? '请求方式不支持' : 'Method not allowed', zh ? '仅接受 GET 回调请求。' : 'Only GET callbacks are accepted.', false)
        return
      }
      const hostHeader = String(req.headers?.host ?? '').toLowerCase()
      const expectedHosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`])
      if (!expectedHosts.has(hostHeader)) {
        reply(403, zh ? '主机校验失败' : 'Invalid host', zh ? '回调主机不匹配。' : 'Unexpected callback host.', false)
        return
      }
      let parsed
      try {
        parsed = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`)
      } catch {
        reply(400, zh ? '无效请求' : 'Invalid request', zh ? '无法解析回调链接。' : 'Could not parse callback URL.', false)
        return
      }
      if (parsed.pathname !== '/callback' && parsed.pathname !== '/callback/') {
        reply(404, zh ? '页面不存在' : 'Not found', zh ? '请返回 DS Bot。' : 'Return to DS Bot.', false)
        return
      }
      const current = activeSetup
      if (!current || current.id !== setupId || current.mode !== 'developer') {
        reply(410, zh ? '登录已过期' : 'Sign-in expired', zh ? '请在 DS Bot 中重新发起 TikTok 登录。' : 'Start TikTok sign-in again in DS Bot.', false)
        return
      }
      const returnedError = parsed.searchParams.get('error')
      if (returnedError) {
        const desc = parsed.searchParams.get('error_description') || returnedError
        abortSetup({ force: false })
        setupError = `TikTok sign-in failed: ${desc}`
        rt.notifyLive?.()
        reply(400, zh ? '已取消 TikTok 登录' : 'TikTok sign-in canceled', desc, false)
        return
      }
      const code = (parsed.searchParams.get('code') ?? '').trim()
      if (code === '') {
        reply(400, zh ? '缺少授权码' : 'Missing authorization code', zh ? 'TikTok 未返回授权码。' : 'No authorization code was returned by TikTok.', false)
        return
      }
      void completeDevCallback(setupId, code, parsed.searchParams.get('state') ?? '').then(
        (result) => {
          if (result.ok) {
            reply(200, zh ? '已连接 TikTok' : 'Connected to TikTok', zh ? '你可以关闭此标签页并返回 DS Bot。' : 'You can close this tab and return to DS Bot.', true)
          } else if (result.status === 400 && result.error === 'State mismatch') {
            reply(400, zh ? '状态校验失败' : 'State mismatch', zh ? '此登录回调与当前会话不匹配，请返回 DS Bot 重试。' : 'This sign-in response does not match the active session. Try again in DS Bot.', false)
          } else {
            reply(result.status, zh ? 'TikTok 登录失败' : 'TikTok sign-in failed', result.error, false)
          }
        },
        (error) => {
          if (error?.code === 'tiktok/duplicate-exchange') {
            reply(409, zh ? '正在完成登录' : 'Sign-in already completing', zh ? '本次登录已在处理中，请返回 DS Bot。' : 'This sign-in is already finishing. Return to DS Bot.', true)
            return
          }
          reply(500, zh ? 'TikTok 登录失败' : 'TikTok sign-in failed', error?.message || 'Could not finish TikTok sign-in.', false)
        },
      )
    })

    await new Promise((resolveListen, rejectListen) => {
      const onError = (error) => {
        server.off('listening', onListening)
        rejectListen(new Error(`Could not listen on local TikTok OAuth callback port ${callbackPortConfig}: ${error?.message ?? String(error)}`))
      }
      const onListening = () => {
        server.off('error', onError)
        const address = server.address()
        if (address && typeof address === 'object') boundPort = address.port
        resolveListen()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(callbackPortConfig, '127.0.0.1')
    })

    if (disposed || myLifecycle !== lifecycleEpoch) {
      await closeServerSafe(server, { force: true })
      throw Object.assign(new Error('TikTok connector connect was canceled.'), { code: 'tiktok/aborted' })
    }

    const redirectUri = `http://127.0.0.1:${boundPort}/callback/`
    const url = buildDevAuthorizeUrl({
      clientKey,
      redirectUri,
      state: stateParam,
      codeChallenge: challenge,
      scopes: TIKTOK_DEV_SCOPES,
    })
    const timer = setTimeout(() => {
      if (activeSetup?.id === setupId) {
        abortSetup({ force: true })
        setupError = 'TikTok sign-in timed out. Try again.'
        rt.notifyLive?.()
      }
    }, OAUTH_PENDING_TIMEOUT_MS)
    timer.unref?.()
    activeSetup = {
      id: setupId,
      mode: 'developer',
      myLifecycle,
      clientKey,
      clientSecret,
      settings,
      stateParam,
      codeVerifier: verifier,
      redirectUri,
      server,
      timer,
      exchanging: false,
      pending: { kind: 'browser', url, redirectUri, manual: false },
    }
    rt.notifyLive?.()
  }

  async function startBusinessFlow({ clientId, clientSecret, redirectUri, settings, myLifecycle }) {
    abortSetup({ force: true })
    await drainClosingServers({ force: true })
    setupError = null
    const setupId = ++setupEpoch
    const stateParam = randomBytes(24).toString('base64url')
    const url = buildBizAuthorizeUrl({
      clientKey: clientId,
      redirectUri,
      state: stateParam,
      scopes: TIKTOK_BIZ_SCOPES,
    })
    const timer = setTimeout(() => {
      if (activeSetup?.id === setupId) {
        abortSetup({ force: true })
        setupError = 'TikTok sign-in timed out. Try again.'
        rt.notifyLive?.()
      }
    }, OAUTH_PENDING_TIMEOUT_MS)
    timer.unref?.()
    activeSetup = {
      id: setupId,
      mode: 'business',
      myLifecycle,
      clientId,
      clientSecret,
      redirectUri,
      settings,
      stateParam,
      timer,
      exchanging: false,
      pending: { kind: 'browser', url, redirectUri, manual: true },
    }
    rt.notifyLive?.()
  }

  async function completeOAuthCode(rawInput) {
    if (rt.readOnly() !== undefined) throw new Error(rt.readOnly())
    const current = activeSetup
    if (!current || !current.mode) throw new Error('Start TikTok sign-in first.')
    const input = String(rawInput ?? '').trim()
    if (input === '') throw new Error('Paste the address you landed on.')
    let code = input
    if (/^https?:\/\//i.test(input)) {
      let parsed
      try { parsed = new URL(input) } catch { throw new Error('Paste the full callback address from your browser.') }
      const returnedError = parsed.searchParams.get('error')
      if (returnedError) {
        const desc = parsed.searchParams.get('error_description') || returnedError
        abortSetup({ force: true })
        setupError = `TikTok sign-in failed: ${desc}`
        rt.notifyLive?.()
        throw new Error(setupError)
      }
      const returnedState = parsed.searchParams.get('state') ?? ''
      if (!timingSafeTextEqual(returnedState, current.stateParam)) {
        throw new Error('This address is not from this sign-in attempt (state mismatch). Copy the whole address again.')
      }
      code = (parsed.searchParams.get('code') ?? parsed.searchParams.get('auth_code') ?? '').trim()
    }
    if (code === '') throw new Error('The address has no authorization code.')
    await completeOAuthExchange(current, code)
  }

  async function connect(body = {}) {
    if (rt.readOnly() !== undefined) throw new Error(rt.readOnly())
    const bodyMode = body.mode === 'business' || body.mode === 'developer' ? body.mode : undefined
    const requestedMode = bodyMode ?? (body.clientId !== undefined || body.redirectUri !== undefined ? 'business' : (saved()?.mode ?? 'developer'))
    const settings = {}
    if (body.readOnly !== undefined) settings.readOnly = body.readOnly === true
    if (Array.isArray(body.offFor)) settings.offFor = [...new Set(body.offFor.filter(id => rt.botOf(id) !== undefined))]
    await host.secrets?.load?.()

    if (requestedMode === 'business') {
      const clientId = validateBizClientId(body.clientId ?? readBizClientId())
      const hasSecretInput = typeof body.clientSecret === 'string' && body.clientSecret.trim() !== ''
      const providedSecret = hasSecretInput ? validateClientSecretForFlow(body.clientSecret) : undefined
      const sameClient = clientId === (saved()?.clientId ?? '')
      const clientSecret = providedSecret ?? (sameClient ? readBizClientSecret() : undefined)
      if (!clientSecret) throw new Error('Enter your TikTok Client Secret.')
      const redirectUri = validateBizRedirectUri(body.redirectUri ?? saved()?.redirectUri ?? '')
      await startBusinessFlow({ clientId, clientSecret, redirectUri, settings, myLifecycle: lifecycleEpoch })
      return
    }

    const clientKey = validateDevClientKey(body.clientKey ?? readDevClientKey())
    const hasSecretInput = typeof body.clientSecret === 'string' && body.clientSecret.trim() !== ''
    const providedSecret = hasSecretInput ? validateClientSecretForFlow(body.clientSecret) : undefined
    const sameClient = clientKey === (saved()?.clientKey ?? '')
    const clientSecret = providedSecret ?? (sameClient ? readDevClientSecret() : undefined)
    if (!clientSecret) throw new Error('Enter your TikTok Client Secret.')
    await startDeveloperFlow({ clientKey, clientSecret, myLifecycle: lifecycleEpoch, settings })
  }

  function validateClientSecretForFlow(raw) {
    const value = String(raw ?? '').trim()
    if (value === '') throw new Error('Enter your TikTok Client Secret.')
    if (value.length > 4096 || !/^[\x21-\x7E]+$/.test(value)) throw new Error('Invalid TikTok Client Secret.')
    return value
  }

  async function cancel() {
    abortSetup({ force: true })
    setupError = null
    rt.notifyLive?.()
  }

  async function disconnect() {
    if (rt.readOnly() !== undefined) throw new Error(rt.readOnly())
    lifecycleEpoch += 1
    abortSetup({ force: true })
    setupError = null
    tokenFailedMode = null
    authError = null
    disposeController.abort(new Error('TikTok connector disconnected'))
    disposeController = new AbortController()
    await host.secrets?.load?.()
    const prior = {
      mode: modeOf(),
      clientKey: saved()?.clientKey,
      clientId: saved()?.clientId,
      redirectUri: saved()?.redirectUri,
      devAccess: readDevAccessToken(),
      devRefresh: readDevRefreshToken(),
      devSecret: readDevClientSecret(),
      bizAccess: readBizAccessToken(),
      bizRefresh: readBizRefreshToken(),
      bizSecret: readBizClientSecret(),
      readOnly: saved()?.readOnly,
      offFor: saved()?.offFor,
    }
    await clearDeveloperSecrets()
    await clearBusinessSecrets()
    if (state.connectors?.tiktok !== undefined) {
      const kept = {}
      if (prior.mode) kept.mode = prior.mode
      if (prior.clientKey) kept.clientKey = prior.clientKey
      if (prior.clientId) kept.clientId = prior.clientId
      if (prior.redirectUri) kept.redirectUri = prior.redirectUri
      if (prior.readOnly === true) kept.readOnly = true
      if (Array.isArray(prior.offFor) && prior.offFor.length > 0) kept.offFor = prior.offFor
      if (Object.keys(kept).length > 0) state.connectors = { ...state.connectors, tiktok: { ...kept, enabled: false } }
      else {
        const next = { ...state.connectors }
        delete next.tiktok
        state.connectors = next
      }
      await rt.save()
    }
    syncTools()
    rt.notifyLive?.()
    const revocations = []
    if (prior.mode === 'developer' && prior.clientKey && prior.devSecret) {
      if (prior.devRefresh) revocations.push(revokeDevToken({ token: prior.devRefresh, clientKey: prior.clientKey, clientSecret: prior.devSecret, apiBase: devApiBase, fetchImpl }))
      if (prior.devAccess) revocations.push(revokeDevToken({ token: prior.devAccess, clientKey: prior.clientKey, clientSecret: prior.devSecret, apiBase: devApiBase, fetchImpl }))
    }
    if (prior.mode === 'business' && prior.clientId && prior.bizSecret) {
      const token = prior.bizRefresh || prior.bizAccess
      if (token) revocations.push(revokeBizToken({ token, clientId: prior.clientId, clientSecret: prior.bizSecret, apiBase: bizApiBase, fetchImpl }))
    }
    if (revocations.length > 0) void Promise.allSettled(revocations)
  }

  async function retry() {
    if (disposed) return
    setupError = null
    const mode = modeOf()
    const myLifecycle = lifecycleEpoch
    try {
      const token = await resolveAccessToken(mode, { forceRefresh: tokenFailedMode === mode || !(mode === 'business' ? readBizAccessToken() : readDevAccessToken()) })
      if (disposed || myLifecycle !== lifecycleEpoch) return
      if (mode === 'business') {
        const info = await track(getBizTokenInfo({ appId: readBizClientId(), accessToken: token, apiBase: bizApiBase, fetchImpl, signal: disposeController.signal }))
        if (!disposed && myLifecycle === lifecycleEpoch && info.scopes.length > 0) {
          await savePatch({ scopes: info.scopes, ...(info.businessId ? { businessId: info.businessId } : {}) })
        }
      } else {
        await track(verifyDevToken({ token, apiBase: devApiBase, fetchImpl, signal: disposeController.signal }))
      }
      if (disposed || myLifecycle !== lifecycleEpoch) return
      tokenFailedMode = null
      authError = null
      syncTools()
      rt.notifyLive?.()
      if (!disposed && isReady() && rt.readOnly?.() === undefined) await host.settleRequests?.('tiktok')
    } catch (error) {
      if (disposed || myLifecycle !== lifecycleEpoch) return
      if (error?.code === 'tiktok/needs-sign-in' || error?.code === 'tiktok/oauth') {
        tokenFailedMode = mode
        authError = error.message
      }
      syncTools()
      rt.notifyLive?.()
    }
  }

  async function set(body = {}) {
    if (rt.readOnly() !== undefined) throw new Error(rt.readOnly())
    const patch = {}
    if (body.readOnly !== undefined) patch.readOnly = body.readOnly === true
    if (Array.isArray(body.offFor)) patch.offFor = [...new Set(body.offFor.filter(id => rt.botOf(id) !== undefined))]
    await savePatch(patch)
    syncTools()
    rt.notifyLive?.()
    rt.reapplyToolMasks?.()
  }

  async function sync(force = false) {
    if (disposed) return
    if (!isEnabled()) {
      syncTools()
      return
    }
    await host.secrets?.load?.()
    const before = mountedTools.size
    syncTools()
    if (before !== mountedTools.size || force) rt.notifyLive?.()
    if (!disposed && isReady() && rt.readOnly?.() === undefined) await host.settleRequests?.('tiktok')
  }

  async function dispose() {
    disposed = true
    lifecycleEpoch += 1
    abortSetup({ force: true })
    disposeController.abort(new Error('TikTok connector is closed'))
    for (const name of [...mountedTools]) {
      mountedTools.delete(name)
      rt.removeTeamTool?.(name)
    }
    await drainClosingServers({ force: true })
    if (activeRuns.size > 0) await Promise.allSettled(activeRuns)
  }

  // --- tools -------------------------------------------------------------

  const hasScopes = (scopes) => {
    const granted = new Set(scopesOf())
    return scopes.every(scope => granted.has(scope))
  }

  const hasAnyScope = (scopes) => {
    if (!Array.isArray(scopes) || scopes.length === 0) return true
    const granted = new Set(scopesOf())
    return scopes.some(scope => granted.has(scope))
  }

  function scopeRefusal(scopes) {
    const granted = new Set(scopesOf())
    const missing = scopes.filter(scope => !granted.has(scope))
    return `The connected TikTok account did not grant the ${missing.join(', ')} permission. Ask the user to reconnect TikTok in Settings → Connectors → TikTok and approve the permission.`
  }

  async function executeQuery(exec, { mode, write = false, scopes = [], anyScopes = [] }, run) {
    await rt.load()
    const self = rt.selfOf(exec.agent?.id)
    const bot = rt.botOf(self)
    if (!bot) return 'Only Bots on the team can use TikTok connector tools.'
    if (disposed || !isEnabled()) return 'The TikTok connector is not connected. Ask the user to connect TikTok in Settings → Connectors.'
    if (host.offFor('tiktok').includes(bot.id)) return 'TikTok is turned off for you. The user can turn it on in your Bot details.'
    if (write && isReadOnlyMode()) return 'TikTok is set to read-only. Ask the user to turn off Read-only in Settings → Connectors → TikTok.'
    if (modeOf() !== mode) {
      return mode === 'business'
        ? 'This TikTok tool needs TikTok API for Business. Ask the user to connect TikTok with the Business app in Settings → Connectors → TikTok.'
        : 'This TikTok tool needs TikTok for Developers. Ask the user to connect TikTok with the Developer app in Settings → Connectors → TikTok.'
    }
    if (!hasScopes(scopes)) return scopeRefusal(scopes)
    if (!hasAnyScope(anyScopes)) return scopeRefusal(anyScopes)

    const combined = exec.signal ? AbortSignal.any([disposeController.signal, exec.signal]) : disposeController.signal
    await acquireSlot(combined)
    try {
      if (disposed || combined.aborted) throw Object.assign(new Error('TikTok query was canceled.'), { code: 'tiktok/aborted' })
      const stateNow = currentState()
      if (stateNow.state !== 'ready') return stateNow.state === 'needs-sign-in'
        ? 'TikTok needs sign-in. Ask the user to reconnect TikTok in Settings → Connectors → TikTok.'
        : 'The TikTok connector is not connected. Ask the user to connect TikTok in Settings → Connectors.'
      const runWithToken = async (token) => {
        return await track(run({
          token,
          signal: combined,
          mode,
          businessId: mode === 'business' ? businessIdOf() : undefined,
          saved: saved(),
        }))
      }
      const token = await resolveAccessToken(mode)
      try {
        return await runWithToken(token)
      } catch (error) {
        let failure = error
        if (failure?.code === 'tiktok/needs-sign-in') {
          // Another request may already have rotated the token while this call
          // was in flight. Reuse that fresh token instead of refreshing again,
          // because a second Business refresh would invalidate the new token.
          const current = readAccessTokenOf(mode)
          if (current && current !== token) {
            try {
              return await runWithToken(current)
            } catch (staleError) {
              if (staleError?.code !== 'tiktok/needs-sign-in') throw new Error(host.reason(staleError))
              failure = staleError
            }
          }
        }
        const refreshAvailable = mode === 'business' ? readBizRefreshToken() : readDevRefreshToken()
        if (failure?.code === 'tiktok/needs-sign-in' && refreshAvailable && rt.readOnly() === undefined) {
          try {
            const refreshed = await resolveAccessToken(mode, { forceRefresh: true })
            return await runWithToken(refreshed)
          } catch (retryError) {
            if (retryError?.code === 'tiktok/needs-sign-in' && !disposed && isEnabled() && modeOf() === mode) {
              tokenFailedMode = mode
              authError = retryError.message
              syncTools()
              rt.notifyLive?.()
            }
            throw new Error(host.reason(retryError))
          }
        }
        if (failure?.code === 'tiktok/needs-sign-in' && !disposed && isEnabled() && modeOf() === mode) {
          tokenFailedMode = mode
          authError = failure.message
          syncTools()
          rt.notifyLive?.()
        }
        throw new Error(host.reason(failure))
      }
    } finally {
      releaseSlot()
    }
  }

  function toolExec(exec, spec, run) {
    return executeQuery(exec, spec, run)
  }

  async function resolveVideoPath(exec, rawPath) {
    const cleanPath = cleanLocalTarget(rawPath, {
      empty: 'No video path given',
      unsupported: 'Unsupported video path',
      invalidFileUrl: 'Invalid video file URL',
    })
    const self = rt.selfOf(exec.agent?.id)
    const bot = rt.botOf(self)
    if (!bot) throw new Error('Only Bots on the team can use TikTok connector tools.')
    const botId = bot.id
    const agent = await rt.resolveAgent?.(exec.agent?.id).catch(() => undefined)
    const baseDir = rt.sessionFolder?.(agent?.session ?? exec.agent?.session) ?? rt.workDirOf?.({ botId }) ?? rt.teamFolder?.() ?? rt.defaultTeamFolder?.()
    if (!baseDir) throw new Error('Workspace unavailable')
    const realOf = async (path) => {
      try {
        return await (rt.realBeyond?.(path) ?? rt.real?.(path) ?? realpath(path))
      } catch {
        return resolve(path)
      }
    }
    const realBase = await realOf(baseDir)
    const roots = [{ dir: baseDir, real: realBase }]
    const extraRoots = [
      rt.teamFolder?.(),
      rt.defaultTeamFolder?.(),
      rt.workDirOf?.({ botId }),
      rt.workDirOf?.({ botId, roomId: rt.groupOwners?.get(exec.agent?.id)?.roomId ?? rt.taskOwners?.get(exec.agent?.id)?.roomId ?? rt.pastOwners?.get(exec.agent?.id)?.roomId }),
    ].filter(Boolean)
    for (const dir of extraRoots) roots.push({ dir, real: await realOf(dir) })
    for (const dir of rt.extraDirsOf?.({ botId }) ?? []) {
      const approved = await approvedRealDirectory(dir)
      if (approved !== undefined) roots.push({ dir, real: approved })
    }
    let realPath
    let authorizedRoot
    if (!isAbsolute(cleanPath)) {
      const openPath = await rootedAccessPath(cleanPath, baseDir, realBase)
      if (openPath === undefined) throw new Error('Video file is outside your working folder.')
      realPath = await realOf(openPath)
      authorizedRoot = realBase
    } else {
      const candidate = resolve(cleanPath)
      const realCandidate = await realOf(candidate)
      const hit = roots.find(root => within(realCandidate, root.real))
      if (hit === undefined) throw new Error('Video file must be inside your working folder or an approved folder.')
      realPath = realCandidate
      authorizedRoot = hit.real
    }
    if (!within(realPath, authorizedRoot)) throw new Error('Video file is outside your working folder.')
    const info = await stat(realPath).catch(() => undefined)
    if (!info || !info.isFile()) throw new Error('Video file was not found.')
    if (info.size <= 0) throw new Error('Video file is empty.')
    if (info.size > MAX_VIDEO_FILE_BYTES) throw new Error('Video exceeds TikTok\'s 4 GB upload limit.')
    if (!VIDEO_EXTENSIONS.has(extname(realPath).toLowerCase())) throw new Error('TikTok accepts MP4, MOV, or WebM video files.')
    for (const sensitive of [resolve(homedir(), '.dsh'), resolve(homedir(), '.ds-bot')]) {
      if (within(realPath, await realOf(sensitive))) throw new Error('Video file is in a protected folder.')
    }
    if (!within(realPath, realBase) && await rt.inData?.(realPath)) throw new Error('Video file is in a protected folder.')
    if (typeof rt.privateOwnerOf === 'function') {
      const owner = await rt.privateOwnerOf(realPath, { self: botId, base: baseDir })
      if (owner !== undefined) throw new Error('Video file belongs to a private folder.')
    }
    return { path: realPath, size: info.size, name: basename(realPath) }
  }

  function publishFormView({ creatorInfo, video, title }) {
    const levels = creatorInfo.privacyLevelOptions.filter(level => Object.hasOwn(PRIVACY_LABELS, level))
    const options = levels.length > 0 ? levels : Object.keys(PRIVACY_LABELS)
    return {
      type: 'stack',
      children: [
        {
          type: 'text',
          text: `Publishing ${video.name} (${(video.size / (1024 * 1024)).toFixed(1)} MB) to ${creatorInfo.creatorNickname || 'your TikTok account'}. Choose the caption and settings, then submit.`,
          // Caption length is enforced by TikTok on submit; the view input caps at 2000 characters.
        },
        { type: 'input', id: 'title', label: 'Caption', placeholder: 'Write a caption (optional)', value: title, multiline: true, maxLength: 2000 },
        {
          type: 'choice',
          id: 'privacy_level',
          label: 'Who can watch this video',
          options: [
            { label: PRIVACY_PLACEHOLDER, value: '' },
            ...options.map(level => ({ label: PRIVACY_LABELS[level], value: level })),
          ],
        },
        ...(creatorInfo.commentDisabled ? [] : [{ type: 'toggle', id: 'allow_comments', label: 'Allow comments', value: false }]),
        ...(creatorInfo.duetDisabled ? [] : [{ type: 'toggle', id: 'allow_duet', label: 'Allow duet', value: false }]),
        ...(creatorInfo.stitchDisabled ? [] : [{ type: 'toggle', id: 'allow_stitch', label: 'Allow stitch', value: false }]),
        { type: 'input', id: 'path', label: 'Video file', value: video.name, readOnly: true },
        { type: 'submit', id: 'publish', label: 'Publish' },
      ],
    }
  }

  async function showPublishForm(exec, { creatorInfo, video, title }) {
    const showView = rt.teamTools.find(def => def.name === 'show_view')
    if (!showView) return 'The TikTok publish confirmation form cannot be shown in this session.'
    const result = await showView.execute({ title: 'Publish to TikTok', view: publishFormView({ creatorInfo, video, title }) }, exec)
    if (typeof result === 'string' && result.startsWith('The view is on screen')) {
      return `${result} After the user submits the form, call tiktok_publish_video again with the same path and the chosen privacy_level, title, allow_comments, allow_duet, and allow_stitch.`
    }
    return typeof result === 'string' ? result : 'The TikTok publish form could not be shown.'
  }

  async function runDeveloperPublish({ exec, args, token, signal }) {
    const video = await resolveVideoPath(exec, args.path)
    const creatorInfo = await queryCreatorInfo({ token, apiBase: devApiBase, fetchImpl, signal })
    if (creatorInfo.maxVideoPostDurationSec !== undefined && creatorInfo.maxVideoPostDurationSec > 0) {
      // Duration is not parsed locally; TikTok checks it at init and reports a clear error.
    }
    const chosenLevel = privacyLevelOf(args.privacy_level)
    if (!args.privacy_level || args.privacy_level === PRIVACY_PLACEHOLDER) {
      return showPublishForm(exec, { creatorInfo, video, title: String(args.title ?? '') })
    }
    if (chosenLevel === '') {
      return `privacy_level must be one of: ${creatorInfo.privacyLevelOptions.join(', ') || Object.keys(PRIVACY_LABELS).join(', ')}. Show the form again with tiktok_publish_video without privacy_level.`
    }
    if (creatorInfo.privacyLevelOptions.length > 0 && !creatorInfo.privacyLevelOptions.includes(chosenLevel)) {
      return `This TikTok account cannot use privacy_level ${chosenLevel}. Available options: ${creatorInfo.privacyLevelOptions.map(level => `${PRIVACY_LABELS[level] ?? level} (${level})`).join(', ')}.`
    }
    const allowComments = args.allow_comments === true && !creatorInfo.commentDisabled
    const allowDuet = args.allow_duet === true && !creatorInfo.duetDisabled
    const allowStitch = args.allow_stitch === true && !creatorInfo.stitchDisabled
    const plan = planVideoChunks(video.size)
    const init = await initDevVideoPublish({
      token,
      title: String(args.title ?? ''),
      privacyLevel: chosenLevel,
      disableComment: !allowComments,
      disableDuet: !allowDuet,
      disableStitch: !allowStitch,
      sourceInfo: {
        source: 'FILE_UPLOAD',
        video_size: video.size,
        chunk_size: plan.chunkSize,
        total_chunk_count: plan.totalChunkCount,
      },
      apiBase: devApiBase,
      fetchImpl,
      signal,
    })
    if (init.publishId === '') throw Object.assign(new Error('TikTok did not return a publish_id.'), { code: 'tiktok/failed' })
    if (!init.uploadUrl) throw Object.assign(new Error('TikTok did not return an upload_url.'), { code: 'tiktok/failed' })
    const upload = await uploadVideoFile({
      uploadUrl: init.uploadUrl,
      path: video.path,
      size: video.size,
      chunkSize: plan.chunkSize,
      totalChunkCount: plan.totalChunkCount,
      fetchImpl,
      signal,
    })
    let status
    try {
      status = await fetchDevPublishStatus({ token, publishId: init.publishId, apiBase: devApiBase, fetchImpl, signal })
    } catch (error) {
      status = { status: 'PROCESSING_UPLOAD', failReason: '', postIds: [], statusError: host.reason(error) }
    }
    const statusLine = status.status === 'PROCESSING_UPLOAD'
      ? `Status: ${status.status}. Use tiktok_post_status with publish_id ${init.publishId} to check when it finishes.`
      : `Status: ${status.status || 'PROCESSING_UPLOAD'}${status.failReason ? ` (${status.failReason})` : ''}${status.postIds?.length ? `, post IDs: ${status.postIds.join(', ')}` : ''}.`
    return [
      `Published video to TikTok (publish_id: ${init.publishId}).`,
      `Uploaded ${upload.uploadedBytes} bytes in ${upload.totalChunkCount} chunk${upload.totalChunkCount === 1 ? '' : 's'}.`,
      `Caption: ${String(args.title ?? '') || '(none)'}; privacy: ${chosenLevel}; comments: ${allowComments ? 'on' : 'off'}, duet: ${allowDuet ? 'on' : 'off'}, stitch: ${allowStitch ? 'on' : 'off'}.`,
      statusLine,
    ].join('\n')
  }

  async function runDraftUpload({ exec, args, token, signal }) {
    const video = await resolveVideoPath(exec, args.path)
    const plan = planVideoChunks(video.size)
    const init = await initDevDraftUpload({
      token,
      sourceInfo: {
        source: 'FILE_UPLOAD',
        video_size: video.size,
        chunk_size: plan.chunkSize,
        total_chunk_count: plan.totalChunkCount,
      },
      apiBase: devApiBase,
      fetchImpl,
      signal,
    })
    if (init.publishId === '') throw Object.assign(new Error('TikTok did not return a publish_id.'), { code: 'tiktok/failed' })
    if (!init.uploadUrl) throw Object.assign(new Error('TikTok did not return an upload_url.'), { code: 'tiktok/failed' })
    const upload = await uploadVideoFile({
      uploadUrl: init.uploadUrl,
      path: video.path,
      size: video.size,
      chunkSize: plan.chunkSize,
      totalChunkCount: plan.totalChunkCount,
      fetchImpl,
      signal,
    })
    return [
      `Uploaded ${video.name} to TikTok drafts (publish_id: ${init.publishId}).`,
      `Uploaded ${upload.uploadedBytes} bytes in ${upload.totalChunkCount} chunk${upload.totalChunkCount === 1 ? '' : 's'}.`,
      'Open TikTok to finish and post the draft from the inbox.',
    ].join('\n')
  }

  function formatDevVideos(result) {
    const videos = Array.isArray(result?.videos) ? result.videos : []
    if (videos.length === 0) return 'No TikTok videos found.'
    return videos.map((video) => {
      const id = stringOrEmpty(video.id) || stringOrEmpty(video.item_id)
      const title = stringOrEmpty(video.title) || stringOrEmpty(video.video_description) || stringOrEmpty(video.caption)
      const url = stringOrEmpty(video.share_url)
      const meta = [formatDate(video.create_time), video.duration ? `${video.duration}s` : ''].filter(Boolean).join(' · ')
      return `- ${id}${title ? `: ${title}` : ''}${meta ? ` (${meta})` : ''}${url ? ` — ${url}` : ''}`
    }).join('\n')
  }

  function formatComments(result) {
    const comments = Array.isArray(result?.comments) ? result.comments : []
    if (comments.length === 0) return 'No TikTok comments found.'
    return comments.map((comment) => {
      const id = stringOrEmpty(comment.comment_id) || stringOrEmpty(comment.id)
      const text = stringOrEmpty(comment.text)
      const user = comment.user && typeof comment.user === 'object'
        ? (stringOrEmpty(comment.user.display_name) || stringOrEmpty(comment.user.username) || stringOrEmpty(comment.user.unique_id))
        : (stringOrEmpty(comment.display_name) || stringOrEmpty(comment.username))
      const meta = [user, formatDate(comment.create_time), comment.like_count !== undefined ? `${comment.like_count} likes` : ''].filter(Boolean).join(' · ')
      const replies = Array.isArray(comment.reply_list) ? comment.reply_list.length : (comment.reply_count !== undefined ? Number(comment.reply_count) : 0)
      return `- [${id}]${meta ? ` ${meta}` : ''}: ${text}${replies ? ` (${replies} replies)` : ''}`
    }).join('\n')
  }

  function formatConversations(result) {
    const conversations = Array.isArray(result?.conversations) ? result.conversations : []
    if (conversations.length === 0) return 'No TikTok conversations found.'
    return conversations.map(conversation => `- ${stringOrEmpty(conversation.conversation_id)}${conversation.update_time ? ` (last message ${formatDate(conversation.update_time)})` : ''}${conversation.unread_count !== undefined ? ` · ${conversation.unread_count} unread` : ''}`).join('\n')
  }

  function formatMessages(result) {
    const messages = Array.isArray(result?.messages) ? result.messages : []
    if (messages.length === 0) return 'No messages in this TikTok conversation.'
    return messages.map((message) => {
      const from = stringOrEmpty(message.sender) || stringOrEmpty(message.sender_id)
      const to = stringOrEmpty(message.recipient)
      const text = stringOrEmpty(message.text) || stringOrEmpty(message.content) || (typeof message.message === 'string' ? message.message : '')
      const time = formatDate(message.timestamp)
      return `- ${time ? `[${time}] ` : ''}${from}${to ? ` → ${to}` : ''}: ${text || '(non-text message)'} (message_id: ${stringOrEmpty(message.message_id)})`
    }).join('\n')
  }

  const commonVideoList = {
    name: 'tiktok_list_videos',
    description: 'List videos posted on the connected TikTok account.',
    parameters: {
      max_count: { type: 'number', description: 'Maximum number of videos to return (1-20 for Developer mode, 1-100 for Business mode)' },
      cursor: { type: 'string', description: 'Pagination cursor from a previous call' },
    },
  }

  const commonProfile = {
    name: 'tiktok_get_profile',
    description: 'Read the connected TikTok account profile.',
    parameters: {},
  }

  const toolEntries = [
    // --- Developer mode ---
    {
      name: 'tiktok_get_creator_info',
      mode: 'developer',
      scopes: ['video.publish'],
      write: false,
      tool: defineTool({
        name: 'tiktok_get_creator_info',
        description: 'Read the connected TikTok creator\'s nickname, allowed privacy levels, interaction locks, and maximum video duration before publishing a video.',
        parameters: {},
        output,
        async execute(_args, exec) {
          return toolExec(exec, { mode: 'developer', scopes: ['video.publish'] }, async ({ token, signal }) => {
            const info = await queryCreatorInfo({ token, apiBase: devApiBase, fetchImpl, signal })
            return [
              `Creator: ${info.creatorNickname || 'unknown'}`,
              `Max video duration: ${info.maxVideoPostDurationSec !== undefined ? `${info.maxVideoPostDurationSec} seconds` : 'account default'}`,
              `Privacy options: ${info.privacyLevelOptions.map(level => `${PRIVACY_LABELS[level] ?? level} (${level})`).join(', ') || 'none reported'}`,
              `Interaction locks: comments ${info.commentDisabled ? 'disabled' : 'allowed'}, duet ${info.duetDisabled ? 'disabled' : 'allowed'}, stitch ${info.stitchDisabled ? 'disabled' : 'allowed'}`,
            ].join('\n')
          })
        },
      }),
    },
    {
      name: 'tiktok_publish_video',
      mode: 'developer',
      scopes: ['video.publish'],
      write: true,
      tool: defineTool({
        name: 'tiktok_publish_video',
        description: 'Publish a local video file to TikTok. First call without privacy_level shows a confirmation form card for the user to choose the caption, privacy level, and interactions; it ends your turn. After the user submits the form, call again with the same path and the chosen privacy_level, title, allow_comments, allow_duet, and allow_stitch. The user must choose privacy explicitly; interaction toggles default to off.',
        parameters: {
          path: { type: 'string', required: true, description: 'Path to the local video file (MP4, MOV, or WebM; max 4 GB) inside your working folder' },
          title: { type: 'string', description: 'Caption for the post (max 2200 characters)' },
          privacy_level: { type: 'string', description: 'Chosen privacy level from the form: PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, or SELF_ONLY (or the displayed label)' },
          allow_comments: { type: 'boolean', description: 'Allow comments; only true when the user turned it on' },
          allow_duet: { type: 'boolean', description: 'Allow duet; only true when the user turned it on' },
          allow_stitch: { type: 'boolean', description: 'Allow stitch; only true when the user turned it on' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'developer', write: true, scopes: ['video.publish'] }, async ({ token, signal }) => runDeveloperPublish({ exec, args, token, signal }))
        },
      }),
    },
    {
      name: 'tiktok_upload_draft',
      mode: 'developer',
      scopes: ['video.upload'],
      write: true,
      tool: defineTool({
        name: 'tiktok_upload_draft',
        description: 'Upload a local video file to the TikTok creator inbox as a draft. The user finishes and posts it in TikTok.',
        parameters: {
          path: { type: 'string', required: true, description: 'Path to the local video file (MP4, MOV, or WebM; max 4 GB) inside your working folder' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'developer', write: true, scopes: ['video.upload'] }, async ({ token, signal }) => runDraftUpload({ exec, args, token, signal }))
        },
      }),
    },
    {
      name: 'tiktok_post_status',
      mode: 'developer',
      anyScopes: ['video.publish', 'video.upload'],
      write: false,
      tool: defineTool({
        name: 'tiktok_post_status',
        description: 'Check the status of a TikTok direct post or draft upload by publish_id.',
        parameters: {
          publish_id: { type: 'string', required: true, description: 'publish_id returned by tiktok_publish_video or tiktok_upload_draft' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'developer', anyScopes: ['video.publish', 'video.upload'] }, async ({ token, signal }) => {
            const status = await fetchDevPublishStatus({ token, publishId: String(args.publish_id ?? ''), apiBase: devApiBase, fetchImpl, signal })
            return [
              `Status: ${status.status || 'unknown'}`,
              ...(status.failReason ? [`Fail reason: ${status.failReason}`] : []),
              ...(status.uploadedBytes !== undefined ? [`Uploaded bytes: ${status.uploadedBytes}`] : []),
              ...(status.postIds.length > 0 ? [`Post IDs: ${status.postIds.join(', ')}`] : []),
            ].join('\n')
          })
        },
      }),
    },
    {
      name: 'tiktok_list_videos',
      mode: 'developer',
      scopes: ['video.list'],
      write: false,
      tool: defineTool({
        ...commonVideoList,
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'developer', scopes: ['video.list'] }, async ({ token, signal }) => {
            const result = await listDevVideos({ token, cursor: args.cursor, maxCount: args.max_count, apiBase: devApiBase, fetchImpl, signal })
            const note = result.hasMore ? '\nMore videos available; pass cursor from the previous page.' : ''
            return `${formatDevVideos(result)}${note}`
          })
        },
      }),
    },
    {
      name: 'tiktok_get_profile',
      mode: 'developer',
      scopes: ['user.info.basic'],
      write: false,
      tool: defineTool({
        ...commonProfile,
        output,
        async execute(_args, exec) {
          return toolExec(exec, { mode: 'developer', scopes: ['user.info.basic'] }, async ({ token, signal }) => {
            const user = await getDevUserInfo({ token, apiBase: devApiBase, fetchImpl, signal })
            return [
              `Account: ${user.username ? `@${user.username}` : (user.displayName || user.openId || 'TikTok Account')}`,
              ...(user.displayName ? [`Display name: ${user.displayName}`] : []),
              ...(user.openId ? [`Open ID: ${user.openId}`] : []),
            ].join('\n')
          })
        },
      }),
    },

    // --- Business mode ---
    {
      name: 'tiktok_list_comments',
      mode: 'business',
      scopes: ['comment.list'],
      write: false,
      tool: defineTool({
        name: 'tiktok_list_comments',
        description: 'List comments on a TikTok video owned by the connected Business account. Get video_id from tiktok_list_videos.',
        parameters: {
          video_id: { type: 'string', required: true, description: 'TikTok video item_id' },
          include_replies: { type: 'boolean', description: 'Include replies inline' },
          max_count: { type: 'number', description: 'Maximum comments to return (1-30)' },
          cursor: { type: 'string', description: 'Pagination cursor' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['comment.list'] }, async ({ token, businessId, signal }) => {
            const result = await listComments({
              token,
              businessId,
              videoId: args.video_id,
              includeReplies: args.include_replies === true,
              maxCount: args.max_count,
              cursor: args.cursor,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return formatComments(result)
          })
        },
      }),
    },
    {
      name: 'tiktok_list_comment_replies',
      mode: 'business',
      scopes: ['comment.list'],
      write: false,
      tool: defineTool({
        name: 'tiktok_list_comment_replies',
        description: 'List replies to a specific comment on a TikTok video owned by the connected Business account.',
        parameters: {
          video_id: { type: 'string', required: true, description: 'TikTok video item_id' },
          comment_id: { type: 'string', required: true, description: 'Parent comment_id from tiktok_list_comments' },
          max_count: { type: 'number', description: 'Maximum replies to return (1-30)' },
          cursor: { type: 'string', description: 'Pagination cursor' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['comment.list'] }, async ({ token, businessId, signal }) => {
            const result = await listCommentReplies({
              token,
              businessId,
              videoId: args.video_id,
              commentId: args.comment_id,
              maxCount: args.max_count,
              cursor: args.cursor,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return formatComments(result)
          })
        },
      }),
    },
    {
      name: 'tiktok_reply_comment',
      mode: 'business',
      scopes: ['comment.list.manage'],
      write: true,
      tool: defineTool({
        name: 'tiktok_reply_comment',
        description: 'Reply to a comment on a TikTok video owned by the connected Business account.',
        parameters: {
          video_id: { type: 'string', required: true, description: 'TikTok video item_id' },
          comment_id: { type: 'string', required: true, description: 'Comment_id to reply to' },
          text: { type: 'string', required: true, description: 'Reply text (max 1200 characters)' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', write: true, scopes: ['comment.list.manage'] }, async ({ token, businessId, signal }) => {
            const result = await replyComment({
              token,
              businessId,
              videoId: args.video_id,
              commentId: args.comment_id,
              text: args.text,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return `Replied to TikTok comment ${args.comment_id} on video ${args.video_id}${result.commentId ? ` (comment_id: ${result.commentId})` : ''}.`
          })
        },
      }),
    },
    {
      name: 'tiktok_create_comment',
      mode: 'business',
      scopes: ['comment.list.manage'],
      write: true,
      tool: defineTool({
        name: 'tiktok_create_comment',
        description: 'Post a new comment on a TikTok video owned by the connected Business account.',
        parameters: {
          video_id: { type: 'string', required: true, description: 'TikTok video item_id' },
          text: { type: 'string', required: true, description: 'Comment text (max 1200 characters)' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', write: true, scopes: ['comment.list.manage'] }, async ({ token, businessId, signal }) => {
            const result = await createComment({
              token,
              businessId,
              videoId: args.video_id,
              text: args.text,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return `Commented on TikTok video ${args.video_id}${result.commentId ? ` (comment_id: ${result.commentId})` : ''}.`
          })
        },
      }),
    },
    {
      name: 'tiktok_list_conversations',
      mode: 'business',
      scopes: ['message.list.read'],
      write: false,
      tool: defineTool({
        name: 'tiktok_list_conversations',
        description: 'List recent TikTok direct message conversations for the connected Business account (conversations from the past 90 days).',
        parameters: {
          conversation_type: { type: 'string', enum: ['SINGLE', 'STRANGER'], description: 'SINGLE (replied conversations) or STRANGER (message requests), default SINGLE' },
          limit: { type: 'number', description: 'Maximum conversations to return (1-100)' },
          cursor: { type: 'number', description: 'Pagination cursor from a previous call' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['message.list.read'] }, async ({ token, businessId, signal }) => {
            const result = await listConversations({
              token,
              businessId,
              conversationType: args.conversation_type,
              limit: args.limit,
              cursor: args.cursor,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return formatConversations(result)
          })
        },
      }),
    },
    {
      name: 'tiktok_list_messages',
      mode: 'business',
      scopes: ['message.list.read'],
      write: false,
      tool: defineTool({
        name: 'tiktok_list_messages',
        description: 'Read the 20 most recent messages in a TikTok direct message conversation.',
        parameters: {
          conversation_id: { type: 'string', required: true, description: 'conversation_id from tiktok_list_conversations' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['message.list.read'] }, async ({ token, businessId, signal }) => {
            const result = await listMessages({ token, businessId, conversationId: args.conversation_id, apiBase: bizApiBase, fetchImpl, signal })
            return formatMessages(result)
          })
        },
      }),
    },
    {
      name: 'tiktok_send_message',
      mode: 'business',
      scopes: ['message.list.send'],
      write: true,
      tool: defineTool({
        name: 'tiktok_send_message',
        description: 'Send a text direct message in an existing TikTok conversation. TikTok only allows replies within 48 hours after the user last messaged the account, up to 10 messages.',
        parameters: {
          conversation_id: { type: 'string', required: true, description: 'conversation_id from tiktok_list_conversations' },
          text: { type: 'string', required: true, description: 'Message text (max 6000 characters)' },
        },
        output,
        async execute(args, exec) {
          validateMessageText(args.text)
          return toolExec(exec, { mode: 'business', write: true, scopes: ['message.list.send'] }, async ({ token, businessId, signal }) => {
            const result = await sendMessage({
              token,
              businessId,
              conversationId: args.conversation_id,
              text: args.text,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return `Sent TikTok direct message${result.messageId ? ` (message_id: ${result.messageId})` : ''} to conversation ${args.conversation_id}.`
          })
        },
      }),
    },
    {
      name: 'tiktok_list_videos',
      mode: 'business',
      scopes: ['video.list'],
      write: false,
      tool: defineTool({
        ...commonVideoList,
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['video.list'] }, async ({ token, businessId, signal }) => {
            const result = await listBizVideos({ token, businessId, maxCount: args.max_count, cursor: args.cursor, apiBase: bizApiBase, fetchImpl, signal })
            return formatDevVideos(result)
          })
        },
      }),
    },
    {
      name: 'tiktok_get_profile',
      mode: 'business',
      anyScopes: ['user.info.basic', 'user.info.profile', 'user.info.username', 'user.info.stats'],
      write: false,
      tool: defineTool({
        ...commonProfile,
        output,
        async execute(_args, exec) {
          return toolExec(exec, { mode: 'business', anyScopes: ['user.info.basic', 'user.info.profile', 'user.info.username', 'user.info.stats'] }, async ({ token, businessId, signal }) => {
            const profile = await getBizProfile({ token, businessId, apiBase: bizApiBase, fetchImpl, signal })
            return [`Account: ${profile.displayName || 'TikTok Business'}`, ...(businessId ? [`Business ID: ${businessId}`] : [])].join('\n')
          })
        },
      }),
    },
    {
      name: 'tiktok_publish_video_url',
      mode: 'business',
      scopes: ['video.publish'],
      write: true,
      tool: defineTool({
        name: 'tiktok_publish_video_url',
        description: 'Publish a video to TikTok from a public https video URL on a domain verified in the TikTok Business app. Call without confirm first to show a confirmation card; after the user confirms, call again with confirmed true.',
        parameters: {
          video_url: { type: 'string', required: true, description: 'Public https URL of the video on a domain verified in the TikTok Business app' },
          caption: { type: 'string', description: 'Caption (max 2200 characters)' },
          upload_to_draft: { type: 'boolean', description: 'Send the video to TikTok drafts instead of publishing publicly' },
          allow_comments: { type: 'boolean', description: 'Allow comments; only true when the user turned it on' },
          allow_duet: { type: 'boolean', description: 'Allow duet; only true when the user turned it on' },
          allow_stitch: { type: 'boolean', description: 'Allow stitch; only true when the user turned it on' },
          confirmed: { type: 'boolean', description: 'Set true only after the user confirms the publish card' },
        },
        output,
        async execute(args, exec) {
          if (args.confirmed !== true) {
            const showView = rt.teamTools.find(def => def.name === 'show_view')
            if (!showView) return 'The TikTok publish confirmation card cannot be shown in this session.'
            const result = await showView.execute({
              title: 'Publish to TikTok',
              view: {
                type: 'stack',
                children: [
                  { type: 'text', text: `Publish ${String(args.video_url ?? '')}${args.upload_to_draft === true ? ' to TikTok drafts' : ' publicly to TikTok'}?` },
                  { type: 'confirm', id: 'confirm_tiktok_publish', confirmLabel: 'Publish', cancelLabel: 'Cancel' },
                ],
              },
            }, exec)
            if (typeof result === 'string' && result.startsWith('The view is on screen')) {
              return `${result} After the user confirms, call tiktok_publish_video_url again with the same arguments and confirmed: true.`
            }
            return typeof result === 'string' ? result : 'The TikTok publish confirmation card could not be shown.'
          }
          return toolExec(exec, { mode: 'business', write: true, scopes: ['video.publish'] }, async ({ token, businessId, signal }) => {
            const result = await publishBusinessVideo({
              token,
              businessId,
              videoUrl: args.video_url,
              caption: args.caption,
              uploadToDraft: args.upload_to_draft === true,
              disableComment: args.allow_comments !== true,
              disableDuet: args.allow_duet !== true,
              disableStitch: args.allow_stitch !== true,
              apiBase: bizApiBase,
              fetchImpl,
              signal,
            })
            return `TikTok accepted the video${result.publishId ? ` (publish_id: ${result.publishId})` : ''}${result.shareId ? `, share_id: ${result.shareId}` : ''}.`
          })
        },
      }),
    },
    {
      name: 'tiktok_business_post_status',
      mode: 'business',
      scopes: ['video.publish'],
      write: false,
      tool: defineTool({
        name: 'tiktok_business_post_status',
        description: 'Check the status of a TikTok Business video publish by publish_id/share_id.',
        parameters: {
          publish_id: { type: 'string', required: true, description: 'publish_id or share_id from tiktok_publish_video_url' },
        },
        output,
        async execute(args, exec) {
          return toolExec(exec, { mode: 'business', scopes: ['video.publish'] }, async ({ token, businessId, signal }) => {
            const status = await fetchBizPublishStatus({ token, businessId, publishId: args.publish_id, apiBase: bizApiBase, fetchImpl, signal })
            return [
              `Status: ${status.status || 'unknown'}`,
              ...(status.failReason ? [`Fail reason: ${status.failReason}`] : []),
              ...(status.postIds.length > 0 ? [`Post IDs: ${status.postIds.join(', ')}`] : []),
            ].join('\n')
          })
        },
      }),
    },
  ]

  const toolByName = new Map(toolEntries.map(entry => [`${entry.mode}:${entry.name}`, entry]))

  function hasToolScopes(entry) {
    if (Array.isArray(entry.scopes) && !hasScopes(entry.scopes)) return false
    if (Array.isArray(entry.anyScopes) && !hasAnyScope(entry.anyScopes)) return false
    return true
  }

  function activeToolNames() {
    if (disposed || !isReady()) return []
    const mode = modeOf()
    const readOnly = isReadOnlyMode()
    return toolEntries
      .filter(entry => entry.mode === mode && (!entry.write || !readOnly) && hasToolScopes(entry))
      .map(entry => entry.name)
  }

  let mountedMode = null

  function syncTools() {
    const desired = new Set(activeToolNames())
    const mode = modeOf()
    if (mountedMode !== mode) {
      for (const name of [...mountedTools]) {
        mountedTools.delete(name)
        rt.removeTeamTool?.(name)
      }
      mountedMode = mode
    }
    for (const name of [...mountedTools]) {
      if (!desired.has(name)) {
        mountedTools.delete(name)
        rt.removeTeamTool?.(name)
      }
    }
    for (const name of desired) {
      if (!mountedTools.has(name)) {
        const entry = toolByName.get(`${mode}:${name}`)
        if (entry === undefined) continue
        mountedTools.add(name)
        rt.addTeamTool?.(entry.tool)
      }
    }
  }

  function rowFor(entry) {
    const { state: stateName, error } = currentState()
    const active = activeSetup
    const mode = active?.mode ?? modeOf()
    const ready = stateName === 'ready'
    const defaultRedirectUri = `http://127.0.0.1:${callbackPortConfig || TIKTOK_DEV_OAUTH_CALLBACK_PORT}/callback/`
    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      about: entry.about,
      auth: entry.auth,
      mode,
      consoleUrl: mode === 'business' ? BIZ_CONSOLE_URL : DEV_CONSOLE_URL,
      redirectUri: active?.redirectUri || saved()?.redirectUri || (mode === 'developer' ? defaultRedirectUri : ''),
      clientKey: mode === 'developer' ? (saved()?.clientKey ?? '') : undefined,
      clientId: mode === 'business' ? (saved()?.clientId ?? '') : undefined,
      hasClientSecret: Boolean(mode === 'business'
        ? (readBizClientSecret() !== null && saved()?.clientId)
        : (readDevClientSecret() !== null && saved()?.clientKey)),
      scopes: mode === 'business' ? scopesOf() : scopesOf(),
      bridged: true,
      state: stateName,
      ...(error !== undefined ? { error } : {}),
      ...(active?.pending ? { pending: active.pending } : {}),
      ...(ready ? { readOnly: isReadOnlyMode() } : {}),
      account: ready ? (saved()?.account || (mode === 'business' ? 'TikTok Business' : 'TikTok Account')) : null,
      offFor: saved()?.offFor ?? [],
      tools: ready ? activeToolNames().length : 0,
    }
  }

  return {
    rowFor,
    currentState,
    isEnabled,
    isReady,
    activeToolNames,
    connect,
    completeOAuthCode,
    cancel,
    disconnect,
    retry,
    set,
    sync,
    dispose,
    _internals: { tools: toolEntries.map(entry => entry.tool) },
  }
}

export const TIKTOK_TOOL_NAMES = [
  'tiktok_get_creator_info',
  'tiktok_publish_video',
  'tiktok_upload_draft',
  'tiktok_post_status',
  'tiktok_list_comments',
  'tiktok_list_comment_replies',
  'tiktok_reply_comment',
  'tiktok_create_comment',
  'tiktok_list_conversations',
  'tiktok_list_messages',
  'tiktok_send_message',
  'tiktok_list_videos',
  'tiktok_get_profile',
  'tiktok_publish_video_url',
  'tiktok_business_post_status',
]

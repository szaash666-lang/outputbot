// Official TikTok API clients for the built-in TikTok connector.
//
// Two independent official surfaces back the connector:
//   - TikTok for Developers (open.tiktokapis.com): Login Kit desktop PKCE,
//     Content Posting API (direct post and draft upload with chunked file
//     upload), Display API video list and user profile.
//   - TikTok API for Business (business-api.tiktok.com/open_api/v1.3):
//     Accounts API publishing/comment management and Business Messaging.
//
// Every host is pinned to the official domains, redirects are refused, request
// bodies and response reads are bounded, and credentials never appear in error
// messages. Business envelopes always answer HTTP 200; `code === 0` is the only
// success signal there.
import { createHash, randomBytes } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import { extname } from 'node:path'

export const DEFAULT_DEV_API_BASE = 'https://open.tiktokapis.com'
export const DEFAULT_BIZ_API_BASE = 'https://business-api.tiktok.com/open_api/v1.3'
export const DEV_AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/'
export const BIZ_AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/'
export const DEV_CONSOLE_URL = 'https://developers.tiktok.com'
export const BIZ_CONSOLE_URL = 'https://business-api.tiktok.com/portal'
export const TIKTOK_DEV_OAUTH_CALLBACK_PORT = 56123

export const TIKTOK_DEV_ACCESS_SECRET = 'CONNECTOR_TIKTOK_DEV_ACCESS_TOKEN'
export const TIKTOK_DEV_REFRESH_SECRET = 'CONNECTOR_TIKTOK_DEV_REFRESH_TOKEN'
export const TIKTOK_DEV_CLIENT_SECRET = 'CONNECTOR_TIKTOK_DEV_CLIENT_SECRET'
export const TIKTOK_BIZ_ACCESS_SECRET = 'CONNECTOR_TIKTOK_BIZ_ACCESS_TOKEN'
export const TIKTOK_BIZ_REFRESH_SECRET = 'CONNECTOR_TIKTOK_BIZ_REFRESH_TOKEN'
export const TIKTOK_BIZ_CLIENT_SECRET = 'CONNECTOR_TIKTOK_BIZ_CLIENT_SECRET'

export const TIKTOK_DEV_SCOPES = ['user.info.basic', 'video.publish', 'video.upload', 'video.list']
export const TIKTOK_BIZ_SCOPES = [
  'user.info.basic',
  'user.info.profile',
  'user.info.username',
  'user.info.stats',
  'video.list',
  'video.publish',
  'comment.list',
  'comment.list.manage',
  'message.list.read',
  'message.list.send',
]

const ALLOWED_DEV_HOST = 'open.tiktokapis.com'
const ALLOWED_BIZ_HOST = 'business-api.tiktok.com'
const ALLOWED_UPLOAD_SUFFIX = '.tiktokapis.com'
const API_TIMEOUT_MS = 20_000
const UPLOAD_TIMEOUT_MS = 10 * 60_000
const REVOKE_TIMEOUT_MS = 5_000
const MAX_API_BODY_BYTES = 2 * 1024 * 1024
const MAX_TOKEN_LENGTH = 4096
const MAX_TIKTOK_TITLE_LENGTH = 2_200
const MAX_COMMENT_TEXT_LENGTH = 1_200
const MAX_MESSAGE_TEXT_LENGTH = 6_000
const MIN_CHUNK_BYTES = 5 * 1024 * 1024
const MAX_CHUNK_BYTES = 64 * 1024 * 1024
const MULTI_CHUNK_BYTES = 20 * 1024 * 1024
const MAX_VIDEO_BYTES = 4 * 1024 * 1024 * 1024
const MAX_CHUNK_COUNT = 1_000
const PRINTABLE_ASCII_RE = /^[\x21-\x7E]+$/
const PRIVACY_LEVELS = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY']

const MIME_BY_EXT = new Map([
  ['.mp4', 'video/mp4'],
  ['.mov', 'video/quicktime'],
  ['.webm', 'video/webm'],
])

function isPinnedBase(raw, host, pathPrefix = '') {
  if (typeof raw !== 'string' || raw.includes('\\')) return false
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') return false
  if (parsed.hostname.toLowerCase() !== host || parsed.port !== '') return false
  if (pathPrefix !== '' && !parsed.pathname.startsWith(pathPrefix)) return false
  if (parsed.search !== '' || parsed.hash !== '') return false
  return true
}

export function isPinnedDevApiBase(raw) {
  return isPinnedBase(raw, ALLOWED_DEV_HOST)
}

export function isPinnedBizApiBase(raw) {
  return isPinnedBase(raw, ALLOWED_BIZ_HOST, '/open_api/v1.3')
}

export function isAllowedTikTokUploadUrl(raw) {
  if (typeof raw !== 'string') return false
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') return false
  if (parsed.port !== '' && parsed.port !== '443') return false
  const host = parsed.hostname.toLowerCase()
  return host === ALLOWED_DEV_HOST || host.endsWith(ALLOWED_UPLOAD_SUFFIX)
}

function resolveDevBase(override) {
  const base = typeof override === 'string' && override.trim() !== '' ? override.trim().replace(/\/+$/, '') : DEFAULT_DEV_API_BASE
  if (!isPinnedDevApiBase(base)) throw new Error('TikTok Developer API base URL must stay on open.tiktokapis.com.')
  return base
}

function resolveBizBase(override) {
  const base = typeof override === 'string' && override.trim() !== '' ? override.trim().replace(/\/+$/, '') : DEFAULT_BIZ_API_BASE
  if (!isPinnedBizApiBase(base)) throw new Error('TikTok Business API base URL must stay on business-api.tiktok.com.')
  return base
}

function stringValue(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export function validateClientKey(raw, label = 'TikTok Client Key') {
  const value = String(raw ?? '').trim()
  if (value === '') throw new Error(`Enter your ${label}.`)
  if (value.length > 512 || !PRINTABLE_ASCII_RE.test(value)) throw new Error(`Invalid ${label}.`)
  return value
}

export const validateDevClientKey = raw => validateClientKey(raw, 'TikTok Client Key')
export const validateBizClientId = raw => validateClientKey(raw, 'TikTok App ID')

export function validateClientSecret(raw, label = 'TikTok Client Secret') {
  const value = String(raw ?? '').trim()
  if (value === '') throw new Error(`Enter your ${label}.`)
  if (value.length > MAX_TOKEN_LENGTH || !PRINTABLE_ASCII_RE.test(value)) throw new Error(`Invalid ${label}.`)
  return value
}

export function validateDevRedirectUri(raw) {
  const value = String(raw ?? '').trim()
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('Enter a valid TikTok callback URL.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('The TikTok callback URL must start with http:// or https://.')
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') throw new Error('Invalid TikTok callback URL.')
  return value
}

export function validateBizRedirectUri(raw) {
  const value = String(raw ?? '').trim()
  if (value === '') throw new Error('Enter the redirect URI registered in your TikTok app.')
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('Enter a valid TikTok redirect URI.')
  }
  if (parsed.protocol !== 'https:') throw new Error('The TikTok Business redirect URI must start with https://.')
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new Error('The TikTok Business redirect URI must be a static https address without query parameters.')
  }
  if (parsed.port !== '') throw new Error('The TikTok Business redirect URI cannot include a port.')
  if (!value.endsWith('/')) throw new Error('The TikTok Business redirect URI must end with a /.')
  return value
}

export function parseScopeList(raw) {
  if (Array.isArray(raw)) return [...new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean))]
  if (typeof raw === 'string') return [...new Set(raw.split(/[\s,]+/).map(item => item.trim()).filter(Boolean))]
  return []
}

export function createDevPkcePair() {
  const verifier = randomBytes(32).toString('hex')
  const challenge = createHash('sha256').update(verifier).digest('hex')
  return { verifier, challenge }
}

export function buildDevAuthorizeUrl({
  clientKey,
  redirectUri,
  state,
  codeChallenge,
  scopes = TIKTOK_DEV_SCOPES,
  authorizeUrl = DEV_AUTHORIZE_URL,
} = {}) {
  const key = validateClientKey(clientKey)
  const uri = validateDevRedirectUri(redirectUri)
  const params = new URLSearchParams({
    client_key: key,
    response_type: 'code',
    scope: parseScopeList(scopes).join(','),
    redirect_uri: uri,
    state: String(state ?? ''),
    code_challenge: String(codeChallenge ?? ''),
    code_challenge_method: 'S256',
  })
  return `${authorizeUrl}?${params.toString()}`
}

export function buildBizAuthorizeUrl({
  clientKey,
  redirectUri,
  state,
  scopes = TIKTOK_BIZ_SCOPES,
  authorizeUrl = BIZ_AUTHORIZE_URL,
} = {}) {
  const key = validateClientIdOrThrow(clientKey)
  const uri = validateBizRedirectUri(redirectUri)
  const params = new URLSearchParams({
    client_key: key,
    response_type: 'code',
    scope: parseScopeList(scopes).join(','),
    redirect_uri: uri,
    state: String(state ?? ''),
    disable_auto_auth: '1',
  })
  return `${authorizeUrl}?${params.toString()}`
}

function validateClientIdOrThrow(raw) {
  const value = String(raw ?? '').trim()
  if (value === '') throw new Error('Enter your TikTok App ID.')
  if (value.length > 512 || !PRINTABLE_ASCII_RE.test(value)) throw new Error('Invalid TikTok App ID.')
  return value
}

function extractErrorDetail(payload, rawText) {
  if (payload && typeof payload === 'object') {
    const nested = payload.error
    if (typeof nested === 'string' && nested.trim() !== '') return nested.trim()
    if (nested && typeof nested === 'object') {
      if (typeof nested.message === 'string' && nested.message.trim() !== '') return nested.message.trim()
      if (typeof nested.description === 'string' && nested.description.trim() !== '') return nested.description.trim()
      if (typeof nested.code === 'string' && nested.code.trim() !== '' && nested.code.trim() !== 'ok') return nested.code.trim()
    }
    if (typeof payload.error_description === 'string' && payload.error_description.trim() !== '') return payload.error_description.trim()
    if (typeof payload.message === 'string' && payload.message.trim() !== '') return payload.message.trim()
    if (typeof payload.detail === 'string' && payload.detail.trim() !== '') return payload.detail.trim()
  }
  return String(rawText ?? '').trim().slice(0, 240)
}

function apiCodeOf(payload) {
  const fromError = payload?.error && typeof payload.error === 'object' ? payload.error.code : undefined
  const fromBody = payload?.code
  const value = fromError !== undefined && fromError !== '' && fromError !== 'ok' ? fromError : fromBody
  const num = Number(value)
  return Number.isFinite(num) && value !== '' && value !== null && value !== undefined ? num : undefined
}

function classifyTikTokError(status, payload, rawText, { oauth = false, context = '' } = {}) {
  const detail = extractErrorDetail(payload, rawText).slice(0, 240)
  const apiCode = apiCodeOf(payload)
  if (oauth) {
    return Object.assign(new Error(`TikTok sign-in failed${detail ? `: ${detail}` : ` (HTTP ${status}).`}`), {
      code: 'tiktok/oauth',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (status === 401 || apiCode === 10501 || apiCode === 10502) {
    return Object.assign(new Error(`TikTok rejected the access token${detail ? `: ${detail}` : '. Sign in again.'}`), {
      code: 'tiktok/needs-sign-in',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (apiCode === 40105 && context === 'message') {
    return Object.assign(new Error('TikTok Business Messaging is not available for this account. The account needs to be a TikTok Business account outside the EEA, Switzerland and the UK, and the app must pass TikTok\'s Data Security and Privacy review (40105).'), {
      code: 'tiktok/ineligible',
      status,
      apiCode,
    })
  }
  if (apiCode === 40105) {
    return Object.assign(new Error(`TikTok rejected the access token${detail ? `: ${detail}` : ' (40105).'}`), {
      code: 'tiktok/needs-sign-in',
      status,
      apiCode,
    })
  }
  if (apiCode === 40130 || /\bscope\b|permission/i.test(detail)) {
    return Object.assign(new Error(`TikTok refused the request because the app or account lacks the required permission${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/scope',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (apiCode === 429 || status === 429 || /rate.?limit|too many requests|spam_risk_too_many_posts/i.test(detail)) {
    return Object.assign(new Error(`TikTok rate limit exceeded${detail ? `: ${detail}` : '. Try again shortly.'}`), {
      code: 'tiktok/rate-limit',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (/unaudited|private account|creator_info|spam_risk|reached_active_user_cap|not eligible|ineligible/i.test(detail)) {
    return Object.assign(new Error(`TikTok refused the request${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/ineligible',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (status === 403) {
    return Object.assign(new Error(`TikTok refused the request${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/forbidden',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (status === 400 || (apiCode !== undefined && [40001, 40002, 40131, 40132].includes(apiCode))) {
    return Object.assign(new Error(`TikTok rejected the request${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/param',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (status === 404) {
    return Object.assign(new Error(`TikTok request failed (HTTP 404)${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/not-found',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  if (status >= 500) {
    return Object.assign(new Error(`TikTok service failed (HTTP ${status})${detail ? `: ${detail}` : '.'}`), {
      code: 'tiktok/unavailable',
      status,
      ...(apiCode !== undefined ? { apiCode } : {}),
    })
  }
  return Object.assign(new Error(`TikTok request failed${status ? ` (HTTP ${status})` : ''}${detail ? `: ${detail}` : '.'}`), {
    code: 'tiktok/failed',
    ...(status ? { status } : {}),
    ...(apiCode !== undefined ? { apiCode } : {}),
  })
}

async function readBoundedText(response, maxBytes = MAX_API_BODY_BYTES) {
  const headerLen = Number(response.headers?.get?.('content-length') ?? 0)
  if (Number.isFinite(headerLen) && headerLen > maxBytes) {
    try { await response.body?.cancel?.() } catch {}
    throw Object.assign(new Error('TikTok response exceeded the maximum size limit.'), { code: 'tiktok/overflow' })
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw Object.assign(new Error('TikTok response exceeded the maximum size limit.'), { code: 'tiktok/overflow' })
    return text
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        try { await reader.cancel() } catch {}
        throw Object.assign(new Error('TikTok response exceeded the maximum size limit.'), { code: 'tiktok/overflow' })
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    try { reader.releaseLock() } catch {}
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function devRequest(pathAndQuery, {
  method = 'GET',
  token,
  headers: extraHeaders,
  jsonBody,
  formBody,
  apiBase,
  fetchImpl = fetch,
  signal,
  timeoutMs = API_TIMEOUT_MS,
  allowStatus = null,
  oauth = false,
} = {}) {
  const base = resolveDevBase(apiBase)
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  const url = `${base}${path}`
  if (!isPinnedDevApiBase(base)) throw new Error('TikTok Developer API URL must stay on open.tiktokapis.com.')
  const headers = { accept: 'application/json', 'user-agent': 'ds-bot-tiktok-connector/1.0', ...extraHeaders }
  if (token !== undefined) {
    const safeToken = validateToken(token)
    headers.authorization = `Bearer ${safeToken}`
  }
  let body
  if (jsonBody !== undefined) {
    headers['content-type'] = 'application/json; charset=UTF-8'
    body = JSON.stringify(jsonBody)
  } else if (formBody !== undefined) {
    headers['content-type'] = 'application/x-www-form-urlencoded'
    body = formBody instanceof URLSearchParams ? formBody.toString() : String(formBody)
  }
  const timer = AbortSignal.timeout(timeoutMs)
  const reqSignal = signal ? AbortSignal.any([signal, timer]) : timer
  let response
  try {
    response = await fetchImpl(url, {
      method,
      redirect: 'manual',
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: reqSignal,
    })
  } catch (error) {
    if (signal?.aborted) throw Object.assign(new Error('TikTok request was canceled.'), { code: 'tiktok/aborted' })
    if (timer.aborted || error?.name === 'TimeoutError') throw Object.assign(new Error('TikTok API request timed out.'), { code: 'tiktok/timeout' })
    throw Object.assign(new Error(`Could not reach TikTok API: ${error?.message ?? String(error)}`), { code: 'tiktok/failed' })
  }
  if (response.status >= 300 && response.status < 400) {
    try { await response.body?.cancel?.() } catch {}
    throw Object.assign(new Error('Refused unexpected redirect from TikTok API.'), { code: 'tiktok/failed' })
  }
  const rawText = await readBoundedText(response)
  let payload = null
  if (rawText.trim() !== '') {
    try { payload = JSON.parse(rawText) } catch { payload = null }
  }
  if (allowStatus && allowStatus.has(response.status)) return { status: response.status, ok: response.ok, payload, rawText }
  if (!response.ok) throw classifyTikTokError(response.status, payload, rawText, { oauth })
  const errCode = payload?.error && typeof payload.error === 'object' ? payload.error.code : undefined
  if (errCode !== undefined && errCode !== null && errCode !== '' && errCode !== 'ok' && errCode !== 0 && errCode !== '0') {
    throw classifyTikTokError(response.status, payload, rawText, { oauth })
  }
  return payload ?? {}
}

async function bizRequest(pathAndQuery, {
  method = 'GET',
  token,
  headers: extraHeaders,
  jsonBody,
  formBody,
  apiBase,
  fetchImpl = fetch,
  signal,
  timeoutMs = API_TIMEOUT_MS,
  oauth = false,
  context = '',
  allowStatus = null,
} = {}) {
  const base = resolveBizBase(apiBase)
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  const url = `${base}${path}`
  const headers = { accept: 'application/json', 'user-agent': 'ds-bot-tiktok-connector/1.0', ...extraHeaders }
  if (token !== undefined) {
    const safeToken = validateToken(token)
    headers['Access-Token'] = safeToken
  }
  let body
  if (jsonBody !== undefined) {
    headers['content-type'] = 'application/json; charset=UTF-8'
    body = JSON.stringify(jsonBody)
  } else if (formBody !== undefined) {
    headers['content-type'] = 'application/x-www-form-urlencoded'
    body = formBody instanceof URLSearchParams ? formBody.toString() : String(formBody)
  }
  const timer = AbortSignal.timeout(timeoutMs)
  const reqSignal = signal ? AbortSignal.any([signal, timer]) : timer
  let response
  try {
    response = await fetchImpl(url, {
      method,
      redirect: 'manual',
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: reqSignal,
    })
  } catch (error) {
    if (signal?.aborted) throw Object.assign(new Error('TikTok request was canceled.'), { code: 'tiktok/aborted' })
    if (timer.aborted || error?.name === 'TimeoutError') throw Object.assign(new Error('TikTok API request timed out.'), { code: 'tiktok/timeout' })
    throw Object.assign(new Error(`Could not reach TikTok API: ${error?.message ?? String(error)}`), { code: 'tiktok/failed' })
  }
  if (response.status >= 300 && response.status < 400) {
    try { await response.body?.cancel?.() } catch {}
    throw Object.assign(new Error('Refused unexpected redirect from TikTok API.'), { code: 'tiktok/failed' })
  }
  const rawText = await readBoundedText(response)
  let payload = null
  if (rawText.trim() !== '') {
    try { payload = JSON.parse(rawText) } catch { payload = null }
  }
  if (allowStatus && allowStatus.has(response.status)) return { status: response.status, ok: response.ok, payload, rawText }
  if (!response.ok) throw classifyTikTokError(response.status, payload, rawText, { oauth, context })
  if (payload === null) throw classifyTikTokError(response.status, payload, rawText, { oauth, context })
  const code = payload?.code
  if (code !== undefined && code !== null && Number(code) !== 0) {
    throw classifyTikTokError(response.status, payload, rawText, { oauth, context })
  }
  return payload?.data ?? {}
}

function validateToken(raw) {
  const value = String(raw ?? '').trim()
  if (value === '') throw new Error('TikTok access token is missing.')
  if (value.length > MAX_TOKEN_LENGTH || !PRINTABLE_ASCII_RE.test(value)) throw new Error('Invalid TikTok access token.')
  return value
}

function normalizeTokenPayload(payload) {
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload
  const accessToken = stringValue(data?.access_token)
  if (accessToken === '') throw Object.assign(new Error('TikTok did not return an access token.'), { code: 'tiktok/oauth' })
  const refreshToken = stringValue(data?.refresh_token) || undefined
  const expiresIn = Number(data?.expires_in)
  const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 86_400 * 1000
  const scopes = parseScopeList(data?.scope)
  const openId = stringValue(data?.open_id) || undefined
  const refreshExpiresIn = Number(data?.refresh_token_expires_in)
  return {
    accessToken,
    ...(refreshToken !== undefined ? { refreshToken } : {}),
    expiresAt,
    scopes,
    ...(openId !== undefined ? { openId } : {}),
    ...(Number.isFinite(refreshExpiresIn) && refreshExpiresIn > 0 ? { refreshExpiresAt: Date.now() + refreshExpiresIn * 1000 } : {}),
  }
}

// --- Developer (TikTok for Developers) -----------------------------------

export async function exchangeDevAuthCode({
  code,
  codeVerifier,
  clientKey,
  clientSecret,
  redirectUri,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const key = validateDevClientKey(clientKey)
  const secret = validateClientSecret(clientSecret)
  const uri = validateDevRedirectUri(redirectUri)
  const form = new URLSearchParams({
    client_key: key,
    client_secret: secret,
    code: String(code ?? '').trim(),
    grant_type: 'authorization_code',
    redirect_uri: uri,
    code_verifier: String(codeVerifier ?? ''),
  })
  const res = await devRequest('/v2/oauth/token/', {
    method: 'POST',
    formBody: form,
    apiBase,
    fetchImpl,
    signal,
    oauth: true,
  })
  return normalizeTokenPayload(res)
}

export async function refreshDevToken({
  refreshToken,
  clientKey,
  clientSecret,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const key = validateDevClientKey(clientKey)
  const secret = validateClientSecret(clientSecret)
  const form = new URLSearchParams({
    client_key: key,
    client_secret: secret,
    grant_type: 'refresh_token',
    refresh_token: validateToken(refreshToken),
  })
  const res = await devRequest('/v2/oauth/token/', {
    method: 'POST',
    formBody: form,
    apiBase,
    fetchImpl,
    signal,
    oauth: true,
  })
  return normalizeTokenPayload(res)
}

export async function revokeDevToken({ token, clientKey, clientSecret, apiBase, fetchImpl = fetch } = {}) {
  if (!token || !clientKey || !clientSecret) return false
  try {
    const form = new URLSearchParams({
      client_key: validateDevClientKey(clientKey),
      client_secret: validateClientSecret(clientSecret),
      token: validateToken(token),
    })
    await devRequest('/v2/oauth/revoke/', {
      method: 'POST',
      formBody: form,
      apiBase,
      fetchImpl,
      timeoutMs: REVOKE_TIMEOUT_MS,
      oauth: true,
    })
    return true
  } catch {
    return false
  }
}

export async function getDevUserInfo({
  token,
  fields = 'open_id,union_id,avatar_url,display_name,username',
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const params = new URLSearchParams({ fields: parseScopeList(fields).join(',') })
  const res = await devRequest(`/v2/user/info/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const user = res?.data?.user && typeof res.data.user === 'object' ? res.data.user : {}
  return {
    openId: stringValue(user.open_id),
    unionId: stringValue(user.union_id),
    displayName: stringValue(user.display_name),
    username: stringValue(user.username),
    avatarUrl: stringValue(user.avatar_url),
  }
}

export async function verifyDevToken({ token, apiBase, fetchImpl = fetch, signal } = {}) {
  const user = await getDevUserInfo({ token, apiBase, fetchImpl, signal })
  if (!user.openId && !user.displayName && !user.username) {
    throw Object.assign(new Error('TikTok did not identify the signed-in account.'), { code: 'tiktok/oauth' })
  }
  const name = user.username ? `@${user.username}` : (user.displayName || 'TikTok Account')
  return { ok: true, account: name, ...user }
}

export async function listDevVideos({
  token,
  cursor,
  maxCount = 20,
  fields = 'id,title,video_description,duration,cover_image_url,share_url,create_time,view_count,like_count,comment_count',
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const safeCount = Math.max(1, Math.min(20, Number.isFinite(Number(maxCount)) ? Math.round(Number(maxCount)) : 20))
  const params = new URLSearchParams({ fields: parseScopeList(fields).join(',') })
  const body = { max_count: safeCount, ...(cursor !== undefined && cursor !== null && cursor !== '' ? { cursor: Number(cursor) } : {}) }
  const res = await devRequest(`/v2/video/list/?${params.toString()}`, {
    method: 'POST',
    token,
    jsonBody: body,
    apiBase,
    fetchImpl,
    signal,
  })
  const videos = Array.isArray(res?.data?.videos) ? res.data.videos : []
  return {
    videos,
    cursor: res?.data?.cursor !== undefined ? res.data.cursor : undefined,
    hasMore: res?.data?.has_more === true,
  }
}

export async function queryCreatorInfo({ token, apiBase, fetchImpl = fetch, signal } = {}) {
  const res = await devRequest('/v2/post/publish/creator_info/query/', {
    method: 'POST',
    token,
    jsonBody: {},
    apiBase,
    fetchImpl,
    signal,
  })
  const data = res?.data && typeof res.data === 'object' ? res.data : res
  return {
    creatorNickname: stringValue(data?.creator_nickname),
    privacyLevelOptions: Array.isArray(data?.privacy_level_options) ? data.privacy_level_options.map(String) : [],
    commentDisabled: data?.comment_disabled === true,
    duetDisabled: data?.duet_disabled === true,
    stitchDisabled: data?.stitch_disabled === true,
    maxVideoPostDurationSec: Number.isFinite(Number(data?.max_video_post_duration_sec)) ? Number(data.max_video_post_duration_sec) : undefined,
  }
}

export function planVideoChunks(size) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Video file is empty.')
  if (size > MAX_VIDEO_BYTES) throw new Error('Video exceeds TikTok\'s 4 GB upload limit.')
  if (size <= MAX_CHUNK_BYTES) return { chunkSize: size, totalChunkCount: 1 }
  const chunkSize = MULTI_CHUNK_BYTES
  const totalChunkCount = Math.floor(size / chunkSize)
  if (totalChunkCount < 1 || totalChunkCount > MAX_CHUNK_COUNT) throw new Error('Video size cannot be split into valid TikTok upload chunks.')
  const last = size - (totalChunkCount - 1) * chunkSize
  if (totalChunkCount > 1 && chunkSize < MIN_CHUNK_BYTES) throw new Error('Video chunk size is below TikTok\'s minimum.')
  if (last > 128 * 1024 * 1024) throw new Error('Video final chunk exceeds TikTok\'s limit.')
  return { chunkSize, totalChunkCount }
}

function validatePrivacyLevel(raw) {
  const value = String(raw ?? '').trim()
  if (!PRIVACY_LEVELS.includes(value)) {
    throw new Error(`privacy_level must be one of: ${PRIVACY_LEVELS.join(', ')}.`)
  }
  return value
}

function validateSourceInfo(sourceInfo) {
  if (!sourceInfo || typeof sourceInfo !== 'object') throw new Error('TikTok source_info is required.')
  const source = stringValue(sourceInfo.source)
  if (source === 'FILE_UPLOAD') {
    const size = Number(sourceInfo.video_size)
    const chunk = Number(sourceInfo.chunk_size)
    const count = Number(sourceInfo.total_chunk_count)
    if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Invalid TikTok video_size.')
    if (!Number.isSafeInteger(chunk) || chunk <= 0) throw new Error('Invalid TikTok chunk_size.')
    if (!Number.isSafeInteger(count) || count <= 0) throw new Error('Invalid TikTok total_chunk_count.')
    return { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count }
  }
  if (source === 'PULL_FROM_URL') {
    const url = stringValue(sourceInfo.video_url)
    if (url === '') throw new Error('TikTok PULL_FROM_URL requires video_url.')
    return { source: 'PULL_FROM_URL', video_url: url }
  }
  throw new Error('TikTok source must be FILE_UPLOAD or PULL_FROM_URL.')
}

export async function initDevVideoPublish({
  token,
  title = '',
  privacyLevel,
  disableComment = false,
  disableDuet = false,
  disableStitch = false,
  videoCoverTimestampMs,
  sourceInfo,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const level = validatePrivacyLevel(privacyLevel)
  const cleanTitle = String(title ?? '')
  if (cleanTitle.length > MAX_TIKTOK_TITLE_LENGTH) throw new Error(`TikTok caption exceeds ${MAX_TIKTOK_TITLE_LENGTH} characters.`)
  const source = validateSourceInfo(sourceInfo)
  const postInfo = {
    privacy_level: level,
    disable_duet: disableDuet === true,
    disable_comment: disableComment === true,
    disable_stitch: disableStitch === true,
    ...(cleanTitle !== '' ? { title: cleanTitle } : {}),
    ...(Number.isFinite(Number(videoCoverTimestampMs)) && Number(videoCoverTimestampMs) >= 0 ? { video_cover_timestamp_ms: Math.round(Number(videoCoverTimestampMs)) } : {}),
  }
  const res = await devRequest('/v2/post/publish/video/init/', {
    method: 'POST',
    token,
    jsonBody: { post_info: postInfo, source_info: source },
    apiBase,
    fetchImpl,
    signal,
  })
  const data = res?.data && typeof res.data === 'object' ? res.data : res
  return {
    publishId: stringValue(data?.publish_id),
    uploadUrl: stringValue(data?.upload_url) || undefined,
  }
}

export async function initDevDraftUpload({
  token,
  sourceInfo,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const source = validateSourceInfo(sourceInfo)
  const res = await devRequest('/v2/post/publish/inbox/video/init/', {
    method: 'POST',
    token,
    jsonBody: { source_info: source },
    apiBase,
    fetchImpl,
    signal,
  })
  const data = res?.data && typeof res.data === 'object' ? res.data : res
  return {
    publishId: stringValue(data?.publish_id),
    uploadUrl: stringValue(data?.upload_url) || undefined,
  }
}

export async function fetchDevPublishStatus({ token, publishId, apiBase, fetchImpl = fetch, signal } = {}) {
  const id = stringValue(publishId)
  if (id === '') throw new Error('publish_id is required.')
  const res = await devRequest('/v2/post/publish/status/fetch/', {
    method: 'POST',
    token,
    jsonBody: { publish_id: id },
    apiBase,
    fetchImpl,
    signal,
  })
  const data = res?.data && typeof res.data === 'object' ? res.data : res
  const postIds = []
  for (const key of ['publicaly_available_post_id', 'publicly_available_post_id']) {
    const raw = data?.[key]
    if (Array.isArray(raw)) postIds.push(...raw.map(String))
  }
  return {
    status: stringValue(data?.status),
    failReason: stringValue(data?.fail_reason),
    uploadedBytes: Number.isFinite(Number(data?.uploaded_bytes)) ? Number(data.uploaded_bytes) : undefined,
    postIds: [...new Set(postIds)],
  }
}

// Streams a local video to TikTok's upload URL in sequential chunks. The file
// handle is read chunk by chunk so a multi-gigabyte video is never buffered in
// memory, and the short-lived upload URL is never called with the access token.
export async function uploadVideoFile({
  uploadUrl,
  path,
  size,
  chunkSize: givenChunkSize,
  totalChunkCount: givenCount,
  fetchImpl = fetch,
  signal,
  mime,
  onProgress,
} = {}) {
  if (!isAllowedTikTokUploadUrl(uploadUrl)) throw new Error('TikTok upload URL must stay on tiktokapis.com.')
  const filePath = String(path ?? '')
  if (filePath === '') throw new Error('Video path is required.')
  const info = size === undefined ? await stat(filePath) : undefined
  const videoSize = Number.isFinite(Number(size)) ? Number(size) : info.size
  const plan = planVideoChunks(videoSize)
  const chunkSize = Number.isFinite(Number(givenChunkSize)) && Number(givenChunkSize) > 0 ? Number(givenChunkSize) : plan.chunkSize
  const totalChunkCount = Number.isFinite(Number(givenCount)) && Number(givenCount) > 0 ? Number(givenCount) : plan.totalChunkCount
  const contentType = mime || MIME_BY_EXT.get(extname(filePath).toLowerCase()) || 'video/mp4'
  const handle = await open(filePath, 'r')
  let uploaded = 0
  try {
    for (let index = 0; index < totalChunkCount; index += 1) {
      if (signal?.aborted) throw Object.assign(new Error('TikTok upload was canceled.'), { code: 'tiktok/aborted' })
      const start = index * chunkSize
      const length = index === totalChunkCount - 1 ? videoSize - start : chunkSize
      if (length <= 0) throw new Error('Invalid TikTok upload chunk range.')
      const buffer = Buffer.allocUnsafe(length)
      let filled = 0
      while (filled < length) {
        const { bytesRead } = await handle.read(buffer, filled, length - filled, start + filled)
        if (bytesRead === 0) throw new Error('Video file ended before its reported size.')
        filled += bytesRead
      }
      const end = start + length - 1
      const timer = AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
      const reqSignal = signal ? AbortSignal.any([signal, timer]) : timer
      let response
      try {
        response = await fetchImpl(uploadUrl, {
          method: 'PUT',
          redirect: 'manual',
          headers: {
            'content-type': contentType,
            'content-length': String(length),
            'content-range': `bytes ${start}-${end}/${videoSize}`,
          },
          body: buffer,
          signal: reqSignal,
        })
      } catch (error) {
        if (signal?.aborted) throw Object.assign(new Error('TikTok upload was canceled.'), { code: 'tiktok/aborted' })
        if (timer.aborted || error?.name === 'TimeoutError') throw Object.assign(new Error('TikTok upload chunk timed out.'), { code: 'tiktok/timeout' })
        throw Object.assign(new Error(`Could not upload video chunk to TikTok: ${error?.message ?? String(error)}`), { code: 'tiktok/failed' })
      }
      if (response.status >= 300 && response.status < 400) {
        try { await response.body?.cancel?.() } catch {}
        throw Object.assign(new Error('Refused unexpected redirect from TikTok upload.'), { code: 'tiktok/failed' })
      }
      const finalChunk = index === totalChunkCount - 1
      if (!response.ok || (finalChunk ? ![200, 201, 206].includes(response.status) : response.status !== 206)) {
        const text = await readBoundedText(response).catch(() => '')
        try { await response.body?.cancel?.() } catch {}
        throw Object.assign(new Error(`TikTok video upload chunk ${index + 1}/${totalChunkCount} failed (HTTP ${response.status})${text ? `: ${String(text).slice(0, 200)}` : ''}`), { code: 'tiktok/failed', status: response.status })
      }
      try { await response.body?.cancel?.() } catch {}
      uploaded += length
      onProgress?.({ uploadedBytes: uploaded, totalBytes: videoSize, chunkIndex: index + 1, totalChunkCount })
    }
  } finally {
    await handle.close().catch(() => {})
  }
  return { uploadedBytes: uploaded, totalBytes: videoSize, chunkSize, totalChunkCount }
}

// --- Business (TikTok API for Business) ----------------------------------

export async function exchangeBizAuthCode({
  authCode,
  clientId,
  clientSecret,
  redirectUri,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = validateBizClientId(clientId)
  const secret = validateClientSecret(clientSecret)
  const uri = validateBizRedirectUri(redirectUri)
  const code = String(authCode ?? '').trim()
  if (code === '') throw new Error('TikTok authorization code is missing.')
  const res = await bizRequest('/tt_user/oauth2/token/', {
    method: 'POST',
    jsonBody: {
      client_id: id,
      client_secret: secret,
      grant_type: 'authorization_code',
      auth_code: code,
      redirect_uri: uri,
    },
    apiBase,
    fetchImpl,
    signal,
    oauth: true,
  })
  return normalizeTokenPayload(res)
}

export async function refreshBizToken({
  refreshToken,
  clientId,
  clientSecret,
  redirectUri,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = validateBizClientId(clientId)
  const secret = validateClientSecret(clientSecret)
  const res = await bizRequest('/tt_user/oauth2/refresh_token/', {
    method: 'POST',
    jsonBody: {
      client_id: id,
      client_secret: secret,
      grant_type: 'refresh_token',
      refresh_token: validateToken(refreshToken),
      ...(redirectUri ? { redirect_uri: validateBizRedirectUri(redirectUri) } : {}),
    },
    apiBase,
    fetchImpl,
    signal,
    oauth: true,
  })
  return normalizeTokenPayload(res)
}

export async function revokeBizToken({ token, clientId, clientSecret, apiBase, fetchImpl = fetch } = {}) {
  if (!token || !clientId || !clientSecret) return false
  try {
    await bizRequest('/tt_user/oauth2/revoke/', {
      method: 'POST',
      jsonBody: {
        client_id: validateBizClientId(clientId),
        client_secret: validateClientSecret(clientSecret),
        access_token: validateToken(token),
      },
      apiBase,
      fetchImpl,
      timeoutMs: REVOKE_TIMEOUT_MS,
      oauth: true,
    })
    return true
  } catch {
    return false
  }
}

export async function getBizTokenInfo({ appId, accessToken, apiBase, fetchImpl = fetch, signal } = {}) {
  const id = validateBizClientId(appId)
  const token = validateToken(accessToken)
  const res = await bizRequest('/tt_user/token_info/get/', {
    method: 'POST',
    jsonBody: { app_id: id, access_token: token },
    apiBase,
    fetchImpl,
    signal,
  })
  const data = res && typeof res === 'object' ? res : {}
  const scopes = parseScopeList(data.scope)
  return {
    openId: stringValue(data.open_id),
    creatorId: stringValue(data.creator_id),
    businessId: stringValue(data.creator_id) || stringValue(data.open_id),
    scopes,
    ...(data.token_type ? { tokenType: stringValue(data.token_type) } : {}),
  }
}

export async function getBizProfile({
  token,
  businessId,
  fields = ['display_name', 'profile_image'],
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  const params = new URLSearchParams({
    business_id: id,
    fields: JSON.stringify(parseScopeList(fields)),
  })
  const data = await bizRequest(`/business/get/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const body = data && typeof data === 'object' ? data : {}
  return {
    displayName: stringValue(body.display_name),
    profileImage: stringValue(body.profile_image),
    raw: body,
  }
}

export async function listBizVideos({
  token,
  businessId,
  fields = ['item_id', 'caption'],
  maxCount,
  cursor,
  videoIds,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  const params = new URLSearchParams({
    business_id: id,
    fields: JSON.stringify(parseScopeList(fields)),
  })
  if (Array.isArray(videoIds) && videoIds.length > 0) params.set('filters', JSON.stringify({ video_ids: videoIds.map(String) }))
  if (Number.isFinite(Number(maxCount)) && Number(maxCount) > 0) params.set('max_count', String(Math.min(100, Math.round(Number(maxCount)))))
  if (cursor !== undefined && cursor !== null && cursor !== '') params.set('cursor', String(cursor))
  const data = await bizRequest(`/business/video/list/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const videos = Array.isArray(data?.videos) ? data.videos : []
  return { videos, cursor: data?.cursor, hasMore: data?.has_more === true }
}

export function validateCommentText(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') throw new Error('Comment text cannot be empty.')
  if (text.length > MAX_COMMENT_TEXT_LENGTH) throw new Error(`Comment exceeds ${MAX_COMMENT_TEXT_LENGTH} characters.`)
  return text
}

export async function listComments({
  token,
  businessId,
  videoId,
  includeReplies = false,
  maxCount = 20,
  cursor,
  sortOrder = 'desc',
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  const video = stringValue(videoId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (video === '') throw new Error('video_id is required.')
  const params = new URLSearchParams({
    business_id: id,
    video_id: video,
    include_replies: includeReplies === true ? 'true' : 'false',
    sort_field: 'create_time',
    sort_order: sortOrder === 'asc' ? 'asc' : 'desc',
    max_count: String(Math.max(1, Math.min(30, Number.isFinite(Number(maxCount)) ? Math.round(Number(maxCount)) : 20))),
  })
  if (cursor !== undefined && cursor !== null && cursor !== '') params.set('cursor', String(cursor))
  const data = await bizRequest(`/business/comment/list/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const comments = Array.isArray(data?.comments) ? data.comments : []
  return { comments, cursor: data?.cursor, hasMore: data?.has_more === true }
}

export async function listCommentReplies({
  token,
  businessId,
  videoId,
  commentId,
  maxCount = 20,
  cursor,
  sortOrder = 'desc',
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  const video = stringValue(videoId)
  const comment = stringValue(commentId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (video === '') throw new Error('video_id is required.')
  if (comment === '') throw new Error('comment_id is required.')
  const params = new URLSearchParams({
    business_id: id,
    video_id: video,
    comment_id: comment,
    sort_field: 'create_time',
    sort_order: sortOrder === 'asc' ? 'asc' : 'desc',
    max_count: String(Math.max(1, Math.min(30, Number.isFinite(Number(maxCount)) ? Math.round(Number(maxCount)) : 20))),
  })
  if (cursor !== undefined && cursor !== null && cursor !== '') params.set('cursor', String(cursor))
  const data = await bizRequest(`/business/comment/reply/list/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const comments = Array.isArray(data?.comments) ? data.comments : []
  return { comments, cursor: data?.cursor, hasMore: data?.has_more === true }
}

export async function createComment({ token, businessId, videoId, text, apiBase, fetchImpl = fetch, signal } = {}) {
  const id = stringValue(businessId)
  const video = stringValue(videoId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (video === '') throw new Error('video_id is required.')
  const cleanText = validateCommentText(text)
  const data = await bizRequest('/business/comment/create/', {
    method: 'POST',
    token,
    jsonBody: { business_id: id, video_id: video, text: cleanText },
    apiBase,
    fetchImpl,
    signal,
  })
  return { commentId: stringValue(data?.comment_id) }
}

export async function replyComment({ token, businessId, videoId, commentId, text, apiBase, fetchImpl = fetch, signal } = {}) {
  const id = stringValue(businessId)
  const video = stringValue(videoId)
  const comment = stringValue(commentId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (video === '') throw new Error('video_id is required.')
  if (comment === '') throw new Error('comment_id is required.')
  const cleanText = validateCommentText(text)
  const data = await bizRequest('/business/comment/reply/create/', {
    method: 'POST',
    token,
    jsonBody: { business_id: id, video_id: video, comment_id: comment, text: cleanText },
    apiBase,
    fetchImpl,
    signal,
  })
  return { commentId: stringValue(data?.comment_id) }
}

export async function listConversations({
  token,
  businessId,
  conversationType = 'SINGLE',
  limit = 50,
  cursor = 0,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  const type = conversationType === 'STRANGER' ? 'STRANGER' : 'SINGLE'
  const params = new URLSearchParams({
    business_id: id,
    conversation_type: type,
    limit: String(Math.max(1, Math.min(100, Number.isFinite(Number(limit)) ? Math.round(Number(limit)) : 50))),
    cursor: String(Number.isFinite(Number(cursor)) && Number(cursor) >= 0 ? Math.round(Number(cursor)) : 0),
  })
  const data = await bizRequest(`/business/message/conversation/list/?${params.toString()}`, { token, apiBase, fetchImpl, signal, context: 'message' })
  const conversations = Array.isArray(data?.conversations) ? data.conversations : []
  return { conversations, cursor: data?.cursor, hasMore: data?.has_more === true }
}

export async function listMessages({
  token,
  businessId,
  conversationId,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  const conversation = stringValue(conversationId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (conversation === '') throw new Error('conversation_id is required.')
  const params = new URLSearchParams({ business_id: id, conversation_id: conversation })
  const data = await bizRequest(`/business/message/content/list/?${params.toString()}`, { token, apiBase, fetchImpl, signal, context: 'message' })
  // URLSearchParams encodes '+' as %2B, which TikTok's conversation id requires.
  const messages = Array.isArray(data?.messages) ? data.messages : []
  return { messages }
}

export function validateMessageText(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') throw new Error('Message text cannot be empty.')
  if (text.length > MAX_MESSAGE_TEXT_LENGTH) throw new Error(`Message exceeds ${MAX_MESSAGE_TEXT_LENGTH} characters.`)
  return text
}

export async function sendMessage({
  token,
  businessId,
  conversationId,
  text,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  const conversation = stringValue(conversationId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (conversation === '') throw new Error('conversation_id is required.')
  const cleanText = validateMessageText(text)
  const data = await bizRequest('/business/message/send/', {
    method: 'POST',
    token,
    jsonBody: {
      business_id: id,
      recipient_type: 'CONVERSATION',
      recipient: conversation,
      message_type: 'TEXT',
      text: { body: cleanText },
    },
    apiBase,
    fetchImpl,
    signal,
    context: 'message',
  })
  const message = data?.message && typeof data.message === 'object' ? data.message : data
  return { messageId: stringValue(message?.message_id) }
}

export async function publishBusinessVideo({
  token,
  businessId,
  videoUrl,
  caption = '',
  uploadToDraft = false,
  disableComment = false,
  disableDuet = false,
  disableStitch = false,
  apiBase,
  fetchImpl = fetch,
  signal,
} = {}) {
  const id = stringValue(businessId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  const url = String(videoUrl ?? '').trim()
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('video_url must be a valid https URL.')
  }
  if (parsed.protocol !== 'https:') throw new Error('video_url must be a valid https URL.')
  const cleanCaption = String(caption ?? '')
  if (cleanCaption.length > MAX_TIKTOK_TITLE_LENGTH) throw new Error(`Caption exceeds ${MAX_TIKTOK_TITLE_LENGTH} characters.`)
  const data = await bizRequest('/business/video/publish/', {
    method: 'POST',
    token,
    jsonBody: {
      business_id: id,
      video_url: url,
      post_info: {
        ...(cleanCaption !== '' ? { caption: cleanCaption } : {}),
        disable_comment: disableComment === true,
        disable_duet: disableDuet === true,
        disable_stitch: disableStitch === true,
        ...(uploadToDraft === true ? { upload_to_draft: true } : {}),
      },
    },
    apiBase,
    fetchImpl,
    signal,
  })
  return {
    shareId: stringValue(data?.share_id),
    publishId: stringValue(data?.publish_id) || stringValue(data?.share_id),
  }
}

export async function fetchBizPublishStatus({ token, businessId, publishId, apiBase, fetchImpl = fetch, signal } = {}) {
  const id = stringValue(businessId)
  const publish = stringValue(publishId)
  if (id === '') throw new Error('TikTok business_id is missing.')
  if (publish === '') throw new Error('publish_id is required.')
  const params = new URLSearchParams({ business_id: id, publish_id: publish })
  const data = await bizRequest(`/business/publish/status/?${params.toString()}`, { token, apiBase, fetchImpl, signal })
  const postIds = Array.isArray(data?.post_ids) ? data.post_ids.map(String) : []
  return {
    status: stringValue(data?.status),
    failReason: stringValue(data?.fail_reason),
    postIds,
  }
}

// Exposed for tests and host configuration checks.
export const TIKTOK_INTERNALS = { PRIVACY_LEVELS, MIN_CHUNK_BYTES, MAX_CHUNK_BYTES, MAX_VIDEO_BYTES }

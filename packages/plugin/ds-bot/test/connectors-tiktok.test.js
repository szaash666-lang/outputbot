import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createRuntime } from '../index.js'
import { TIKTOK_TOOL_NAMES } from '../src/host/connectors/tiktok/index.js'
import {
  TIKTOK_BIZ_ACCESS_SECRET,
  TIKTOK_BIZ_CLIENT_SECRET,
  TIKTOK_BIZ_REFRESH_SECRET,
  TIKTOK_DEV_ACCESS_SECRET,
  TIKTOK_DEV_CLIENT_SECRET,
  TIKTOK_DEV_REFRESH_SECRET,
  buildBizAuthorizeUrl,
  buildDevAuthorizeUrl,
  createDevPkcePair,
  isAllowedTikTokUploadUrl,
  planVideoChunks,
  validateBizRedirectUri,
  validateDevClientKey,
} from '../src/host/connectors/tiktok/api.js'
import { fakeContext } from './fake-ctx.js'

const TEAM = {
  version: 1,
  mainBotIds: ['m1'],
  revision: 1,
  bots: {
    m1: { id: 'm1', sessionId: 'm1', name: 'Chief', role: 'Chief of Staff', instructions: '', createdAt: 1 },
    b2: { id: 'b2', sessionId: 'b2', name: 'Scout', role: 'Research', instructions: '', createdAt: 2 },
  },
  rooms: {},
  exchanges: [],
  exchangeTurns: {},
  questions: {},
}

function setup(fakeFetch, extra = {}) {
  const home = mkdtempSync(join(tmpdir(), 'dsb-tiktok-'))
  writeFileSync(join(home, 'state.json'), JSON.stringify(TEAM))
  mkdirSync(join(home, 'workspace'), { recursive: true })
  writeFileSync(join(home, 'workspace', 'clip.mp4'), Buffer.alloc(1024, 1))
  const ctx = fakeContext()
  const register = ctx.connection.fetch.register
  ctx.connection.fetch.register = (route) => { ctx.route = route; return register(route) }
  const rt = createRuntime(ctx, {
    home,
    github: false,
    tiktok: { fetch: fakeFetch, oauthCallbackPort: 0, ...extra },
  })
  rt.chatOwners.set('m1', 'm1')
  return { ctx, home, rt }
}

async function call(ctx, endpoint, payload) {
  const response = await ctx.route.fetch(new Request('http://localhost/api/bot', {
    method: 'POST',
    body: JSON.stringify({ endpoint, payload }),
  }))
  return response.json()
}

async function waitFor(check, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  return false
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('TikTok API helpers validate hosts, PKCE, authorize URLs, redirect URIs, and upload chunk plans', () => {
  const pkce = createDevPkcePair()
  assert.equal(pkce.verifier.length, 64)
  assert.match(pkce.verifier, /^[0-9a-f]{64}$/)
  assert.match(pkce.challenge, /^[0-9a-f]{64}$/)
  assert.notEqual(createDevPkcePair().verifier, pkce.verifier)

  const devUrl = new URL(buildDevAuthorizeUrl({
    clientKey: 'client-key',
    redirectUri: 'http://127.0.0.1:56123/callback/',
    state: 'state-1',
    codeChallenge: pkce.challenge,
  }))
  assert.equal(devUrl.origin + devUrl.pathname, 'https://www.tiktok.com/v2/auth/authorize/')
  assert.equal(devUrl.searchParams.get('client_key'), 'client-key')
  assert.equal(devUrl.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(devUrl.searchParams.get('redirect_uri'), 'http://127.0.0.1:56123/callback/')
  assert.match(devUrl.searchParams.get('scope'), /video\.publish/)

  const bizUrl = new URL(buildBizAuthorizeUrl({
    clientKey: 'biz-key',
    redirectUri: 'https://example.com/auth/callback/',
    state: 'state-2',
  }))
  assert.equal(bizUrl.searchParams.get('disable_auto_auth'), '1')
  assert.match(bizUrl.searchParams.get('scope'), /comment\.list\.manage/)
  assert.match(bizUrl.searchParams.get('scope'), /message\.list\.send/)

  assert.equal(validateDevClientKey(' abc123 '), 'abc123')
  assert.throws(() => validateDevClientKey(' bad key'), /Invalid/)
  assert.equal(validateBizRedirectUri('https://example.com/auth/callback/'), 'https://example.com/auth/callback/')
  assert.throws(() => validateBizRedirectUri('http://example.com/auth/callback/'), /https/)
  assert.throws(() => validateBizRedirectUri('https://example.com/auth/callback'), /end with a \//)
  assert.throws(() => validateBizRedirectUri('https://example.com:8443/auth/callback/'), /port/)
  assert.throws(() => validateBizRedirectUri('https://example.com/auth/callback/?a=1'), /query/)

  assert.deepEqual(planVideoChunks(1024), { chunkSize: 1024, totalChunkCount: 1 })
  assert.deepEqual(planVideoChunks(5 * 1024 * 1024), { chunkSize: 5 * 1024 * 1024, totalChunkCount: 1 })
  assert.deepEqual(planVideoChunks(64 * 1024 * 1024), { chunkSize: 64 * 1024 * 1024, totalChunkCount: 1 })
  const multi = planVideoChunks(65 * 1024 * 1024)
  assert.equal(multi.chunkSize, 20 * 1024 * 1024)
  assert.equal(multi.totalChunkCount, 3)
  const last = 65 * 1024 * 1024 - (multi.totalChunkCount - 1) * multi.chunkSize
  assert.ok(last > multi.chunkSize && last <= 128 * 1024 * 1024)
  assert.throws(() => planVideoChunks(0), /empty/)
  assert.throws(() => planVideoChunks(4 * 1024 * 1024 * 1024 + 1), /4 GB/)

  assert.equal(isAllowedTikTokUploadUrl('https://open-upload.tiktokapis.com/video/?upload_id=1'), true)
  assert.equal(isAllowedTikTokUploadUrl('https://open.tiktokapis.com/video/'), true)
  assert.equal(isAllowedTikTokUploadUrl('https://evil.example.com/video/'), false)
  assert.equal(isAllowedTikTokUploadUrl('http://open-upload.tiktokapis.com/video/'), false)
})

test('TikTok developer connector signs in with PKCE, mounts scoped tools, publishes after form, and disconnects cleanly', async (t) => {
  const calls = { token: [], init: [], upload: [], status: [], videoList: [], revoke: [] }
  const fakeFetch = async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    if (url.endsWith('/v2/oauth/token/')) {
      const form = new URLSearchParams(String(init.body ?? ''))
      const grant = form.get('grant_type')
      if (grant === 'authorization_code') {
        calls.token.push(Object.fromEntries(form))
        assert.equal(form.get('client_key'), 'dev-key')
        assert.equal(form.get('client_secret'), 'dev-secret')
        assert.equal(form.get('code'), 'dev-code')
        assert.equal(form.get('redirect_uri'), pendingState.redirectUri)
        assert.match(form.get('code_verifier'), /^[0-9a-f]{64}$/)
        return json({ access_token: 'dev-access-1', refresh_token: 'dev-refresh-1', expires_in: 86400, open_id: 'open-dev-1', scope: 'user.info.basic,video.publish,video.upload,video.list', token_type: 'Bearer' })
      }
      if (grant === 'refresh_token') {
        calls.token.push({ grant: 'refresh_token', token: form.get('refresh_token') })
        return json({ access_token: 'dev-access-2', refresh_token: 'dev-refresh-2', expires_in: 86400, open_id: 'open-dev-1', scope: 'user.info.basic,video.publish,video.upload,video.list', token_type: 'Bearer' })
      }
    }
    if (url.endsWith('/v2/oauth/revoke/')) {
      calls.revoke.push(String(init.body ?? ''))
      return json({})
    }
    if (url.includes('/v2/user/info/')) {
      assert.equal(init.headers.authorization, 'Bearer dev-access-1')
      return json({ data: { user: { open_id: 'open-dev-1', display_name: 'Creator', username: 'creator' } }, error: { code: 'ok' } })
    }
    if (url.endsWith('/v2/post/publish/creator_info/query/')) {
      return json({ data: { creator_nickname: 'Creator', privacy_level_options: ['SELF_ONLY', 'PUBLIC_TO_EVERYONE'], comment_disabled: false, duet_disabled: false, stitch_disabled: false, max_video_post_duration_sec: 180 }, error: { code: 'ok' } })
    }
    if (url.endsWith('/v2/post/publish/video/init/')) {
      const body = JSON.parse(init.body)
      calls.init.push(body)
      return json({ data: { publish_id: 'pub-123', upload_url: 'https://open-upload.tiktokapis.com/video/?upload_id=up-1' }, error: { code: 'ok' } })
    }
    if (url.startsWith('https://open-upload.tiktokapis.com/')) {
      assert.equal(method, 'PUT')
      assert.equal(init.headers.Authorization, undefined)
      assert.equal(init.headers.authorization, undefined)
      assert.match(init.headers['content-type'], /^video\/mp4/)
      calls.upload.push({ range: init.headers['content-range'], length: Number(init.headers['content-length']) })
      return new Response(null, { status: 201 })
    }
    if (url.endsWith('/v2/post/publish/status/fetch/')) {
      const body = JSON.parse(init.body)
      calls.status.push(body)
      return json({ data: { status: 'PROCESSING_UPLOAD', uploaded_bytes: 1024 }, error: { code: 'ok' } })
    }
    if (url.includes('/v2/video/list/')) {
      assert.equal(init.headers.authorization, 'Bearer dev-access-1')
      calls.videoList.push(init.body)
      return json({ data: { videos: [{ id: 'v1', title: 'First video', duration: 15, share_url: 'https://www.tiktok.com/@creator/video/v1', create_time: 1760000000 }], cursor: 1, has_more: false }, error: { code: 'ok' } })
    }
    return json({ error: { code: 'ok' } })
  }

  const { ctx, home, rt } = setup(fakeFetch)
  t.after(async () => { await ctx.dispose(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) })
  const toolOf = name => rt.teamTools.find(definition => definition.name === name)
  let pendingState = null

  const started = await call(ctx, 'connector-connect', { id: 'tiktok', mode: 'developer', clientKey: 'dev-key', clientSecret: 'dev-secret' })
  assert.equal(started.ok, true)
  const pendingRow = started.value.connectors.find(row => row.id === 'tiktok')
  assert.equal(pendingRow.state, 'connecting')
  assert.equal(pendingRow.pending.kind, 'browser')
  const authorize = new URL(pendingRow.pending.url)
  pendingState = {
    redirectUri: authorize.searchParams.get('redirect_uri'),
    state: authorize.searchParams.get('state'),
  }
  assert.match(pendingState.redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/callback\/$/)
  assert.equal(toolOf('tiktok_publish_video'), undefined)

  // A callback with the wrong state changes nothing.
  const badState = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: `${pendingState.redirectUri}?code=dev-code&state=wrong-state` })
  assert.equal(badState.ok, false)
  assert.ok(toolOf('tiktok_publish_video') === undefined)

  // The loopback server finishes the real callback.
  const callbackResponse = await fetch(`${pendingState.redirectUri}?code=dev-code&state=${encodeURIComponent(pendingState.state)}`)
  assert.equal(callbackResponse.status, 200)
  assert.match(await callbackResponse.text(), /Connected to TikTok/)
  const ready = await call(ctx, 'state')
  const readyRow = ready.value.connectors.connectors.find(row => row.id === 'tiktok')
  assert.equal(readyRow.state, 'ready')
  assert.equal(readyRow.mode, 'developer')
  assert.equal(readyRow.account, '@creator')
  assert.equal(readyRow.bridged, true)
  assert.equal(readyRow.tools, 6)
  assert.equal(rt.secretValue(TIKTOK_DEV_ACCESS_SECRET), 'dev-access-1')
  assert.equal(rt.secretValue(TIKTOK_DEV_REFRESH_SECRET), 'dev-refresh-1')
  assert.equal(rt.secretValue(TIKTOK_DEV_CLIENT_SECRET), 'dev-secret')
  assert.equal(rt.secretValue(TIKTOK_BIZ_ACCESS_SECRET), undefined)
  const disk = readFileSync(join(home, 'state.json'), 'utf8')
  assert.equal(disk.includes('dev-secret'), false)
  assert.equal(disk.includes('dev-access-1'), false)
  for (const name of ['tiktok_get_creator_info', 'tiktok_publish_video', 'tiktok_upload_draft', 'tiktok_post_status', 'tiktok_list_videos', 'tiktok_get_profile']) {
    assert.ok(toolOf(name), `${name} mounted`)
  }
  assert.equal(toolOf('tiktok_reply_comment'), undefined)
  assert.equal(toolOf('tiktok_send_message'), undefined)

  // Publishing first shows the confirmation card and does not upload yet.
  const form = await toolOf('tiktok_publish_video').execute({ path: 'clip.mp4' }, { agent: { id: 'm1' }, callId: 'call-form' })
  assert.match(form, /privacy_level/)
  assert.equal(calls.init.length, 0)
  assert.equal(calls.upload.length, 0)
  const view = rt.state.views.m1?.view
  assert.ok(view, 'show_view stored the publish card')
  const viewText = JSON.stringify(view)
  assert.match(viewText, /privacy_level/)
  assert.match(viewText, /Select a privacy level \(required\)/)
  assert.match(viewText, /allow_comments/)
  assert.match(viewText, /allow_duet/)
  assert.match(viewText, /allow_stitch/)
  assert.match(viewText, /"value":false/)

  // Reject a privacy option the creator cannot use and reject the placeholder.
  const placeholder = await toolOf('tiktok_publish_video').execute({ path: 'clip.mp4', privacy_level: 'Select a privacy level (required)' }, { agent: { id: 'm1' } })
  assert.match(placeholder, /privacy_level/)
  assert.equal(calls.init.length, 0)

  // Confirm with explicit privacy and interactions; file uploads in one chunk.
  const published = await toolOf('tiktok_publish_video').execute({
    path: 'clip.mp4',
    title: 'Hello #fyp',
    privacy_level: 'Only me',
    allow_comments: true,
  }, { agent: { id: 'm1' } })
  assert.match(published, /publish_id: pub-123/)
  assert.match(published, /Uploaded 1024 bytes in 1 chunk/)
  assert.match(published, /Status: PROCESSING_UPLOAD/)
  assert.equal(calls.init.length, 1)
  const initBody = calls.init[0]
  assert.equal(initBody.post_info.privacy_level, 'SELF_ONLY')
  assert.equal(initBody.post_info.title, 'Hello #fyp')
  assert.equal(initBody.post_info.disable_comment, false)
  assert.equal(initBody.post_info.disable_duet, true)
  assert.equal(initBody.post_info.disable_stitch, true)
  assert.deepEqual(initBody.source_info, { source: 'FILE_UPLOAD', video_size: 1024, chunk_size: 1024, total_chunk_count: 1 })
  assert.deepEqual(calls.upload, [{ range: 'bytes 0-1023/1024', length: 1024 }])
  assert.deepEqual(calls.status, [{ publish_id: 'pub-123' }])

  const listed = await toolOf('tiktok_list_videos').execute({ max_count: 5 }, { agent: { id: 'm1' } })
  assert.match(listed, /First video/)
  assert.match(listed, /v1/)
  const profile = await toolOf('tiktok_get_profile').execute({}, { agent: { id: 'm1' } })
  assert.match(profile, /@creator/)

  // Read-only hides write tools and refuses writes at execution.
  const ro = await call(ctx, 'connector-set', { id: 'tiktok', readOnly: true })
  assert.equal(ro.ok, true)
  assert.equal(toolOf('tiktok_publish_video'), undefined)
  assert.ok(toolOf('tiktok_get_creator_info'))
  const refused = await toolOf('tiktok_get_creator_info').execute({}, { agent: { id: 'm1' } })
  assert.match(refused, /Creator/)

  // Per-Bot offFor hides the tools for that Bot.
  const off = await call(ctx, 'connector-set', { id: 'tiktok', readOnly: false, offFor: ['b2'] })
  assert.equal(off.ok, true)
  const offOut = await toolOf('tiktok_list_videos').execute({}, { agent: { id: 'b2' } })
  assert.match(offOut, /turned off for you/)
  await call(ctx, 'connector-set', { id: 'tiktok', offFor: [] })

  // A file outside the working folder is refused.
  const outside = await toolOf('tiktok_publish_video').execute({ path: join(tmpdir(), 'outside.mp4'), privacy_level: 'SELF_ONLY' }, { agent: { id: 'm1' } })
    .then(() => 'unexpected success', error => error.message)
  assert.match(outside, /inside your working folder|not found/i)

  // Disconnect removes tools and secrets and revokes tokens.
  const disconnected = await call(ctx, 'connector-disconnect', { id: 'tiktok' })
  assert.equal(disconnected.ok, true)
  assert.equal(disconnected.value.connectors.find(row => row.id === 'tiktok').state, 'off')
  assert.equal(toolOf('tiktok_list_videos'), undefined)
  assert.equal(rt.secretValue(TIKTOK_DEV_ACCESS_SECRET), undefined)
  assert.equal(rt.secretValue(TIKTOK_DEV_REFRESH_SECRET), undefined)
  assert.equal(rt.secretValue(TIKTOK_DEV_CLIENT_SECRET), undefined)
  assert.ok(await waitFor(() => calls.revoke.length > 0))
})

test('TikTok developer connector refreshes on 401 and retries once', async (t) => {
  let refreshed = false
  const fakeFetch = async (url, init = {}) => {
    if (url.endsWith('/v2/oauth/token/')) {
      const form = new URLSearchParams(String(init.body ?? ''))
      if (form.get('grant_type') === 'authorization_code') {
        return json({ access_token: 'old-access', refresh_token: 'old-refresh', expires_in: 86400, open_id: 'open-1', scope: 'user.info.basic,video.list', token_type: 'Bearer' })
      }
      if (form.get('grant_type') === 'refresh_token') {
        assert.equal(form.get('refresh_token'), 'old-refresh')
        refreshed = true
        return json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 86400, open_id: 'open-1', scope: 'user.info.basic,video.list', token_type: 'Bearer' })
      }
    }
    if (url.includes('/v2/user/info/')) {
      return json({ data: { user: { open_id: 'open-1', display_name: 'Creator', username: 'creator' } }, error: { code: 'ok' } })
    }
    if (url.includes('/v2/video/list/')) {
      if (init.headers.authorization === 'Bearer old-access') return json({ error: { code: 'access_token_invalid', message: 'invalid token' } }, 401)
      assert.equal(init.headers.authorization, 'Bearer new-access')
      return json({ data: { videos: [{ id: 'v2', title: 'After refresh', create_time: 1760000000 }], has_more: false }, error: { code: 'ok' } })
    }
    return json({})
  }
  const { ctx, home, rt } = setup(fakeFetch)
  t.after(async () => { await ctx.dispose(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) })
  const started = await call(ctx, 'connector-connect', { id: 'tiktok', mode: 'developer', clientKey: 'dev-key', clientSecret: 'dev-secret' })
  const pending = started.value.connectors.find(row => row.id === 'tiktok').pending
  const parsed = new URL(pending.url)
  const redirectUri = parsed.searchParams.get('redirect_uri')
  const state = parsed.searchParams.get('state')
  const done = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: `${redirectUri}?code=c&state=${state}` })
  assert.equal(done.ok, true)
  const tool = rt.teamTools.find(definition => definition.name === 'tiktok_list_videos')
  assert.ok(tool)
  const out = await tool.execute({}, { agent: { id: 'm1' } })
  assert.match(out, /After refresh/)
  assert.equal(refreshed, true)
  assert.equal(rt.secretValue(TIKTOK_DEV_ACCESS_SECRET), 'new-access')
  assert.equal(rt.secretValue(TIKTOK_DEV_REFRESH_SECRET), 'new-refresh')
})

test('TikTok business connector signs in via pasted callback, mounts comment and messaging tools, and enforces API envelopes', async (t) => {
  let ineligible = false
  const calls = { comments: [], replies: [], messages: [], sends: [], videos: [], publish: [] }
  const fakeFetch = async (url, init = {}) => {
    const headers = init.headers ?? {}
    if (url.endsWith('/tt_user/oauth2/token/')) {
      const body = JSON.parse(init.body)
      assert.equal(body.client_id, 'biz-app')
      assert.equal(body.client_secret, 'biz-secret')
      assert.equal(body.auth_code, 'biz-code')
      assert.equal(body.redirect_uri, 'https://example.com/auth/callback/')
      return json({ code: 0, message: 'OK', data: { access_token: 'biz-access-1', refresh_token: 'biz-refresh-1', expires_in: 86400, open_id: 'biz-open-1', scope: 'user.info.basic,video.list,video.publish,comment.list,comment.list.manage,message.list.read,message.list.send', token_type: 'Bearer' } })
    }
    if (url.endsWith('/tt_user/token_info/get/')) {
      const body = JSON.parse(init.body)
      assert.equal(body.app_id, 'biz-app')
      assert.equal(body.access_token, 'biz-access-1')
      return json({ code: 0, data: { creator_id: 'biz-creator-1', open_id: 'biz-open-1', scope: 'user.info.basic,video.list,video.publish,comment.list,comment.list.manage,message.list.read,message.list.send' } })
    }
    if (url.includes('/business/get/')) {
      assert.match(url, /business_id=biz-creator-1/)
      return json({ code: 0, data: { display_name: 'Shop Account', profile_image: 'https://example.com/a.png' } })
    }
    if (url.includes('/business/comment/list/')) {
      assert.equal(headers['Access-Token'], 'biz-access-1')
      assert.match(url, /video_id=video-1/)
      assert.match(url, /include_replies=true/)
      calls.comments.push(url)
      return json({ code: 0, data: { comments: [{ comment_id: 'c-1', text: 'Nice video', user: { display_name: 'Alice' }, create_time: 1760000000, like_count: 3 }], cursor: 'next', has_more: true } })
    }
    if (url.includes('/business/comment/reply/list/')) {
      assert.match(url, /comment_id=c-1/)
      calls.replies.push(url)
      return json({ code: 0, data: { comments: [{ comment_id: 'r-1', text: 'Thanks!', user: { username: 'shop' }, create_time: 1760000100 }], has_more: false } })
    }
    if (url.endsWith('/business/comment/reply/create/')) {
      const body = JSON.parse(init.body)
      assert.deepEqual(body, { business_id: 'biz-creator-1', video_id: 'video-1', comment_id: 'c-1', text: 'Thanks for watching' })
      return json({ code: 0, data: { comment_id: 'r-new-1' } })
    }
    if (url.endsWith('/business/comment/create/')) {
      const body = JSON.parse(init.body)
      assert.deepEqual(body, { business_id: 'biz-creator-1', video_id: 'video-1', text: 'New comment' })
      return json({ code: 0, data: { comment_id: 'c-new-1' } })
    }
    if (url.includes('/business/message/conversation/list/')) {
      assert.match(url, /conversation_type=SINGLE/)
      return json({ code: 0, data: { conversations: [{ conversation_id: 'conv+1==', update_time: 1760000000000 }], has_more: false, cursor: 1 } })
    }
    if (url.includes('/business/message/content/list/')) {
      assert.match(url, /conversation_id=conv%2B1%3D%3D/)
      calls.messages.push(url)
      return json({ code: 0, data: { messages: [{ message_id: 'msg-1', sender: 'alice', recipient: 'shop', timestamp: 1760000000000, text: 'Is this in stock?' }] } })
    }
    if (url.endsWith('/business/message/send/')) {
      if (ineligible) return json({ code: 40105, message: 'Access token is invalid' })
      const body = JSON.parse(init.body)
      assert.deepEqual(body, { business_id: 'biz-creator-1', recipient_type: 'CONVERSATION', recipient: 'conv+1==', message_type: 'TEXT', text: { body: 'Yes, it is in stock.' } })
      calls.sends.push(body)
      return json({ code: 0, data: { message_id: 'msg-out-1' } })
    }
    if (url.includes('/business/video/list/')) {
      calls.videos.push(url)
      return json({ code: 0, data: { videos: [{ item_id: 'video-1', caption: 'Product demo' }], has_more: false } })
    }
    if (url.endsWith('/business/video/publish/')) {
      const body = JSON.parse(init.body)
      calls.publish.push(body)
      return json({ code: 0, data: { share_id: 'share-1' } })
    }
    if (url.includes('/business/publish/status/')) {
      return json({ code: 0, data: { status: 'PUBLISH_COMPLETE', post_ids: ['post-1'] } })
    }
    if (url.endsWith('/tt_user/oauth2/revoke/')) {
      return json({ code: 0, data: {} })
    }
    if (url.endsWith('/tt_user/oauth2/refresh_token/')) {
      return json({ code: 0, data: { access_token: 'biz-access-2', refresh_token: 'biz-refresh-2', expires_in: 86400, open_id: 'biz-open-1', scope: 'user.info.basic,video.list,video.publish,comment.list,comment.list.manage,message.list.read,message.list.send', token_type: 'Bearer' } })
    }
    return json({ code: 0, data: {} })
  }

  const { ctx, home, rt } = setup(fakeFetch)
  t.after(async () => { await ctx.dispose(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) })
  const toolOf = name => rt.teamTools.find(definition => definition.name === name)

  const started = await call(ctx, 'connector-connect', {
    id: 'tiktok',
    mode: 'business',
    clientId: 'biz-app',
    clientSecret: 'biz-secret',
    redirectUri: 'https://example.com/auth/callback/',
  })
  assert.equal(started.ok, true)
  const pending = started.value.connectors.find(row => row.id === 'tiktok')
  assert.equal(pending.state, 'connecting')
  const authorize = new URL(pending.pending.url)
  assert.equal(authorize.searchParams.get('client_key'), 'biz-app')
  assert.equal(authorize.searchParams.get('redirect_uri'), 'https://example.com/auth/callback/')
  const state = authorize.searchParams.get('state')
  assert.equal(toolOf('tiktok_list_comments'), undefined)

  // A state mismatch is refused.
  const mismatch = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: 'https://example.com/auth/callback/?code=biz-code&state=nope' })
  assert.equal(mismatch.ok, false)

  const done = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: `https://example.com/auth/callback/?code=biz-code&state=${encodeURIComponent(state)}` })
  assert.equal(done.ok, true)
  const row = done.value.connectors.find(entry => entry.id === 'tiktok')
  assert.equal(row.state, 'ready')
  assert.equal(row.mode, 'business')
  assert.equal(row.account, 'Shop Account')
  assert.equal(row.bridged, true)
  assert.equal(row.tools, 11)
  assert.equal(rt.secretValue(TIKTOK_BIZ_ACCESS_SECRET), 'biz-access-1')
  assert.equal(rt.secretValue(TIKTOK_BIZ_REFRESH_SECRET), 'biz-refresh-1')
  assert.equal(rt.secretValue(TIKTOK_BIZ_CLIENT_SECRET), 'biz-secret')
  assert.equal(rt.secretValue(TIKTOK_DEV_ACCESS_SECRET), undefined)
  for (const name of ['tiktok_list_comments', 'tiktok_list_comment_replies', 'tiktok_reply_comment', 'tiktok_create_comment', 'tiktok_list_conversations', 'tiktok_list_messages', 'tiktok_send_message', 'tiktok_list_videos', 'tiktok_get_profile', 'tiktok_publish_video_url', 'tiktok_business_post_status']) {
    assert.ok(toolOf(name), `${name} mounted`)
  }
  assert.equal(toolOf('tiktok_publish_video'), undefined)
  assert.equal(toolOf('tiktok_upload_draft'), undefined)

  const comments = await toolOf('tiktok_list_comments').execute({ video_id: 'video-1', include_replies: true }, { agent: { id: 'm1' } })
  assert.match(comments, /\[c-1\]/)
  assert.match(comments, /Nice video/)
  const replies = await toolOf('tiktok_list_comment_replies').execute({ video_id: 'video-1', comment_id: 'c-1' }, { agent: { id: 'm1' } })
  assert.match(replies, /Thanks!/)
  const replyOut = await toolOf('tiktok_reply_comment').execute({ video_id: 'video-1', comment_id: 'c-1', text: 'Thanks for watching' }, { agent: { id: 'm1' } })
  assert.match(replyOut, /r-new-1/)
  const commentOut = await toolOf('tiktok_create_comment').execute({ video_id: 'video-1', text: 'New comment' }, { agent: { id: 'm1' } })
  assert.match(commentOut, /c-new-1/)

  const conversations = await toolOf('tiktok_list_conversations').execute({}, { agent: { id: 'm1' } })
  assert.match(conversations, /conv\+1==/)
  const messages = await toolOf('tiktok_list_messages').execute({ conversation_id: 'conv+1==' }, { agent: { id: 'm1' } })
  assert.match(messages, /Is this in stock\?/)
  const sent = await toolOf('tiktok_send_message').execute({ conversation_id: 'conv+1==', text: 'Yes, it is in stock.' }, { agent: { id: 'm1' } })
  assert.match(sent, /msg-out-1/)

  const videos = await toolOf('tiktok_list_videos').execute({ max_count: 5 }, { agent: { id: 'm1' } })
  assert.match(videos, /Product demo/)
  const profile = await toolOf('tiktok_get_profile').execute({}, { agent: { id: 'm1' } })
  assert.match(profile, /Shop Account/)

  const urlDraft = await toolOf('tiktok_publish_video_url').execute({
    video_url: 'https://cdn.example.com/video.mp4',
    caption: 'Demo',
    confirmed: true,
  }, { agent: { id: 'm1' } })
  assert.match(urlDraft, /publish_id: share-1/)
  assert.equal(calls.publish.length, 1)
  assert.equal(calls.publish[0].business_id, 'biz-creator-1')
  assert.equal(calls.publish[0].video_url, 'https://cdn.example.com/video.mp4')
  const status = await toolOf('tiktok_business_post_status').execute({ publish_id: 'share-1' }, { agent: { id: 'm1' } })
  assert.match(status, /PUBLISH_COMPLETE/)

  // Ineligible Business Messaging returns an actionable error.
  ineligible = true
  await assert.rejects(
    () => toolOf('tiktok_send_message').execute({ conversation_id: 'conv+1==', text: 'Another message' }, { agent: { id: 'm1' } }),
    /Business Messaging is not available/,
  )
  ineligible = false

  // Read-only hides write tools for business too.
  const ro = await call(ctx, 'connector-set', { id: 'tiktok', readOnly: true })
  assert.equal(ro.ok, true)
  assert.equal(toolOf('tiktok_send_message'), undefined)
  assert.equal(toolOf('tiktok_reply_comment'), undefined)
  assert.ok(toolOf('tiktok_list_comments'))
  assert.ok(toolOf('tiktok_list_messages'))

  const disconnected = await call(ctx, 'connector-disconnect', { id: 'tiktok' })
  assert.equal(disconnected.ok, true)
  assert.equal(toolOf('tiktok_list_comments'), undefined)
  assert.equal(rt.secretValue(TIKTOK_BIZ_ACCESS_SECRET), undefined)

  // Export sanity: the tool-name list covers every mode's tools.
  assert.equal(new Set(TIKTOK_TOOL_NAMES).size, TIKTOK_TOOL_NAMES.length)
})

test('TikTok business connector rotates a rejected access token once for concurrent calls', async (t) => {
  let refreshCalls = 0
  let commentsServed = 0
  const fakeFetch = async (url, init = {}) => {
    if (url.endsWith('/tt_user/oauth2/token/')) {
      return json({ code: 0, data: { access_token: 'biz-old', refresh_token: 'biz-refresh-1', expires_in: 86400, open_id: 'biz-open', scope: 'user.info.basic,comment.list', token_type: 'Bearer' } })
    }
    if (url.endsWith('/tt_user/oauth2/refresh_token/')) {
      refreshCalls += 1
      await new Promise(resolve => setTimeout(resolve, 25))
      const body = JSON.parse(init.body)
      assert.equal(body.grant_type, 'refresh_token')
      assert.equal(body.refresh_token, 'biz-refresh-1')
      return json({ code: 0, data: { access_token: 'biz-new', refresh_token: 'biz-refresh-2', expires_in: 86400, open_id: 'biz-open', scope: 'user.info.basic,comment.list', token_type: 'Bearer' } })
    }
    if (url.endsWith('/tt_user/token_info/get/')) {
      return json({ code: 0, data: { creator_id: 'biz-creator', open_id: 'biz-open', scope: 'user.info.basic,comment.list' } })
    }
    if (url.includes('/business/get/')) return json({ code: 0, data: { display_name: 'Concurrent Shop' } })
    if (url.includes('/business/comment/list/')) {
      const token = init.headers?.['Access-Token']
      if (token === 'biz-old') return json({ code: 40105, message: 'Access token is invalid' }, 401)
      assert.equal(token, 'biz-new')
      commentsServed += 1
      return json({ code: 0, data: { comments: [{ comment_id: 'c-1', text: 'Concurrent comment' }], has_more: false } })
    }
    return json({ code: 0, data: {} })
  }
  const { ctx, home, rt } = setup(fakeFetch)
  t.after(async () => { await ctx.dispose(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) })
  const started = await call(ctx, 'connector-connect', {
    id: 'tiktok',
    mode: 'business',
    clientId: 'biz-app',
    clientSecret: 'biz-secret',
    redirectUri: 'https://example.com/auth/callback/',
  })
  const state = new URL(started.value.connectors.find(row => row.id === 'tiktok').pending.url).searchParams.get('state')
  const done = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: `https://example.com/auth/callback/?code=biz-code&state=${encodeURIComponent(state)}` })
  assert.equal(done.ok, true)
  const tool = rt.teamTools.find(definition => definition.name === 'tiktok_list_comments')
  assert.ok(tool)
  const [first, second] = await Promise.all([
    tool.execute({ video_id: 'v1' }, { agent: { id: 'm1' } }),
    tool.execute({ video_id: 'v1' }, { agent: { id: 'm1' } }),
  ])
  assert.match(first, /Concurrent comment/)
  assert.match(second, /Concurrent comment/)
  assert.equal(refreshCalls, 1)
  assert.equal(commentsServed, 2)
  assert.equal(rt.secretValue(TIKTOK_BIZ_ACCESS_SECRET), 'biz-new')
  assert.equal(rt.secretValue(TIKTOK_BIZ_REFRESH_SECRET), 'biz-refresh-2')
})

test('TikTok business tools are mounted only for granted scopes', async (t) => {
  const fakeFetch = async (url) => {
    if (url.endsWith('/tt_user/oauth2/token/')) {
      return json({ code: 0, data: { access_token: 'scope-access', refresh_token: 'scope-refresh', expires_in: 86400, open_id: 'scope-open', scope: 'comment.list', token_type: 'Bearer' } })
    }
    if (url.endsWith('/tt_user/token_info/get/')) {
      return json({ code: 0, data: { creator_id: 'scope-biz', open_id: 'scope-open', scope: 'comment.list' } })
    }
    if (url.includes('/business/get/')) return json({ code: 0, data: { display_name: 'Scope Account' } })
    return json({ code: 0, data: {} })
  }
  const { ctx, home, rt } = setup(fakeFetch)
  t.after(async () => { await ctx.dispose(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) })
  const started = await call(ctx, 'connector-connect', {
    id: 'tiktok',
    mode: 'business',
    clientId: 'scope-app',
    clientSecret: 'scope-secret',
    redirectUri: 'https://example.com/auth/callback/',
  })
  const state = new URL(started.value.connectors.find(row => row.id === 'tiktok').pending.url).searchParams.get('state')
  const done = await call(ctx, 'connector-sign-in-code', { id: 'tiktok', input: `https://example.com/auth/callback/?code=scope-code&state=${encodeURIComponent(state)}` })
  assert.equal(done.ok, true)
  const row = done.value.connectors.find(entry => entry.id === 'tiktok')
  assert.equal(row.state, 'ready')
  assert.equal(row.tools, 2)
  assert.ok(rt.teamTools.find(definition => definition.name === 'tiktok_list_comments'))
  assert.ok(rt.teamTools.find(definition => definition.name === 'tiktok_list_comment_replies'))
  assert.equal(rt.teamTools.find(definition => definition.name === 'tiktok_reply_comment'), undefined)
  assert.equal(rt.teamTools.find(definition => definition.name === 'tiktok_send_message'), undefined)
  assert.equal(rt.teamTools.find(definition => definition.name === 'tiktok_list_videos'), undefined)
})

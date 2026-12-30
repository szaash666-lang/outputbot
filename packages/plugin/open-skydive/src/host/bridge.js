// Loopback observe bridge for Open Skydive MCP. v0.7.0 ships the MCP client
// half of this protocol; the desktop tree does not host the server, so the
// plugin binds 127.0.0.1 and refuses click/type routes.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

function sendJson(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  const body = JSON.parse(raw)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Expected JSON object')
  }
  return body
}

export async function startObserveBridge({
  token = randomBytes(32).toString('hex'),
  capture,
  status = () => ({}),
} = {}) {
  if (typeof capture !== 'function') throw new Error('Observe bridge requires a capture function.')
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.authorization !== `Bearer ${token}`) {
        sendJson(res, 401, { error: 'Unauthorized' })
        return
      }
      if (req.method === 'GET' && req.url === '/v1/status') {
        sendJson(res, 200, {
          ok: true,
          desktop: true,
          guide: true,
          phase: 'observe',
          scope: 'screen',
          localOcr: true,
          ...status(),
        })
        return
      }
      if (req.method === 'GET' && req.url === '/v1/observe') {
        const image = await capture()
        sendJson(res, 200, { ok: true, image })
        return
      }
      if (req.method === 'POST' && req.url === '/v1/annotate') {
        const body = await readBody(req)
        const list = Array.isArray(body.actions) ? body.actions : body.action ? [body.action] : []
        sendJson(res, 200, { ok: true, count: list.length, mode: 'accepted' })
        return
      }
      if (req.method === 'POST' && req.url === '/v1/stop') {
        sendJson(res, 200, { ok: true })
        return
      }
      if (req.method === 'POST' && (req.url === '/v1/act')) {
        sendJson(res, 403, { error: 'Open Skydive observe bridge refuses desktop actions.' })
        return
      }
      sendJson(res, 404, { error: 'Not found' })
    } catch (error) {
      sendJson(res, 400, { error: error?.message ?? String(error) })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  return {
    port: address.port,
    token,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  }
}

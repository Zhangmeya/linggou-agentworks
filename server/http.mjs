import { createServer } from 'node:http'
import { statSync, createReadStream } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { DomainError } from '../domain/service.ts'
import { database, HttpError, ensure } from './store.mjs'
import { createSecurity } from './auth.mjs'
import { commit, snapshotFor } from './permissions.mjs'
import { sendFile, saveFile, validateName, MAX_FILE } from './files.mjs'
import { version } from '../domain/constants.ts'

const mimes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}
async function readBody(req, maxSize) {
  if (Number(req.headers['content-length']) > maxSize) throw new HttpError(413, '超出允许的大小')
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxSize) throw new HttpError(413, '超出允许的大小')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

async function json(req) {
  ensure(req.headers['content-type']?.split(';')[0].trim() === 'application/json', 415, '请求格式错误')
  const buffer = await readBody(req, 2 * 1024 * 1024)
  let body
  try {
    body = JSON.parse(buffer.toString())
  } catch {
    throw new HttpError(400, '请求内容错误')
  }
  ensure(body && typeof body === 'object' && !Array.isArray(body), 400, '请求格式错误')
  return body
}

export function validateOrigin(origin) {
  if (!origin) return ''
  const url = new URL(origin)
  ensure(
    url.protocol === 'https:' && url.origin === origin && !url.username && !url.password,
    400,
    '对外地址必须是完整 HTTPS 源站地址，请不要填写路径或末尾斜杠',
  )
  return origin
}
export function makeServer({ folder, dist, dev = false, trial = false, origin = '' }) {
  validateOrigin(origin)
  ensure(!origin || (trial && !dev), 400, '只有独立内测服务可以配置对外地址')
  const db = database(folder, trial)
  const security = createSecurity(db, trial, origin)
  const external = origin && new URL(origin).host
  let uploading = 0
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; base-uri 'none'",
    )
    try {
      const port = server.address().port
      const local = ['127.0.0.1:' + port, 'localhost:' + port]
      const host = req.headers.host
      const from = req.headers.origin
      const url = new URL(req.url, 'http://127.0.0.1')
      const path = url.pathname
      const probe = path === '/api/health' || path === '/api/ready'
      ensure(
        external ? host === external || (probe && local.includes(host)) : local.includes(host),
        403,
        '此地址未获授权',
      )
      const expected = origin || 'http://' + host
      const devOrigin = dev && !trial && from === 'http://127.0.0.1:5187'
      ensure(!from || from === expected || devOrigin, 403, '请求来源无效')
      if (trial && req.method === 'POST') ensure(from === expected, 403, '请从当前平台页面提交请求')
      if (req.method === 'GET' && probe) {
        if (path === '/api/ready') {
          const row = db.prepare('SELECT revision FROM workspace WHERE id=1').get()
          ensure(
            row && statSync(resolve(dist, 'index.html'), { throwIfNoEntry: false })?.isFile(),
            503,
            '服务正在准备',
          )
        }
        return send(res, 200, { name: 'linggou-agentworks', version, mode: trial ? 'trial' : 'demo', ok: true })
      }
      if (req.method === 'GET' && path === '/api/session') {
        const logged = security.session(req, false)
        return send(res, 200, { mode: trial ? 'trial' : 'demo', company: security.org, ...logged })
      }
      if (req.method === 'GET' && path === '/api/workspace') {
        const { viewer } = security.session(req)
        return send(res, 200, snapshotFor(db, viewer))
      }
      if (req.method === 'POST' && path === '/api/command') {
        const body = await json(req)
        const { viewer } = security.session(req, true, true)
        return send(res, 200, commit(db, body, viewer))
      }
      if (req.method === 'POST' && path === '/api/files') {
        const { viewer } = security.session(req, true, true)
        const name = url.searchParams.get('name')?.trim()
        validateName(name, viewer)
        ensure(req.headers['content-type'] === 'application/octet-stream', 415, '文件请求格式错误')
        ensure(uploading < 4, 429, '同时上传的文件较多，请稍后再试')
        uploading++
        try {
          const bytes = await readBody(req, MAX_FILE)
          const current = security.session(req, true, true)
          return send(res, 201, saveFile(db, current.viewer, name, bytes))
        } finally {
          uploading--
        }
      }
      if (req.method === 'GET' && /^\/api\/files\/[a-f0-9-]+$/.test(path)) {
        const { viewer } = security.session(req)
        return sendFile(db, res, viewer, path.slice(11), url.searchParams.has('avatar'))
      }
      if (trial && req.method === 'GET' && path === '/api/invitations')
        return send(res, 200, security.list(security.session(req).viewer))
      if (trial && req.method === 'GET' && path === '/api/accounts')
        return send(res, 200, security.overview(security.session(req).viewer))
      if (trial && req.method === 'POST' && path.startsWith('/api/')) {
        const body = await json(req)
        return send(res, 200, await security.action(path, body, req, res))
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '不支持该操作')
      if (path.startsWith('/api/')) throw new HttpError(404, '接口不存在')
      const file = resolve(dist, path === '/' ? 'index.html' : '.' + path)
      if (
        !file.startsWith(resolve(dist) + sep) ||
        !mimes[extname(file)] ||
        !statSync(file, { throwIfNoEntry: false })?.isFile()
      )
        throw new HttpError(404, '未找到页面，请检查应用资源')
      if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      res.writeHead(200, { 'Content-Type': mimes[extname(file)] })
      if (req.method === 'HEAD') return res.end()
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch (e) {
      const status = e instanceof DomainError ? 422 : e.status || 500
      if (status === 500) console.error(e.name, e.code || '服务处理错误')
      if (!res.headersSent) send(res, status, { error: status === 500 ? '服务处理失败，请联系管理员' : e.message })
    }
  })
  server.headersTimeout = 15000
  server.requestTimeout = 120000
  server.on('close', () => db.close())
  return server
}

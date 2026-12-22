import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdirSync, statSync, createReadStream } from 'node:fs'
import { join, resolve, extname, sep } from 'node:path'
import { seed } from '../domain/seed.ts'
import { apply, DomainError } from '../domain/service.ts'
import { commandSchema } from '../domain/model.ts'

const mimes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}
const MAX_FILE = 50 * 1024 * 1024
class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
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
function init(db) {
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL)',
  )
  db.exec(
    'CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, content BLOB NOT NULL)',
  )
  if (!db.prepare('SELECT 1 FROM workspace').get())
    db.prepare('INSERT INTO workspace VALUES (1,1,?)').run(JSON.stringify(seed()))
}
function snapshot(db) {
  const row = db.prepare('SELECT revision,data FROM workspace WHERE id=1').get()
  return { revision: row.revision, data: JSON.parse(row.data) }
}
function commit(db, body) {
  const parsed = commandSchema.safeParse(body?.command)
  if (!parsed.success) {
    const problem = parsed.error.issues[0]
    throw new HttpError(
      422,
      /[\u4e00-\u9fa5]/.test(problem.message) ? problem.message : '表单中有无效内容，请核对必填项、字数和数值范围',
    )
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const { revision, data } = snapshot(db)
    if (body.revision !== revision) throw new HttpError(409, '工作区刚刚更新，已加载最新数据，请检查后重试')
    const id = apply(data, parsed.data, (file) => {
      const row = db
        .prepare('SELECT name,size FROM files WHERE id=?')
        .get(typeof file === 'string' ? file : file.id)
      return (
        row &&
        (typeof file === 'string'
          ? /\.(jpg|jpeg|png|webp)$/i.test(row.name) && row.size <= 2097152
          : row.name === file.name && row.size === file.size)
      )
    })
    db.prepare('UPDATE workspace SET revision=?,data=? WHERE id=1').run(revision + 1, JSON.stringify(data))
    db.exec('COMMIT')
    return { revision: revision + 1, data, id }
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export function makeServer({ folder, dist, dev = false }) {
  mkdirSync(folder, { recursive: true })
  const db = new DatabaseSync(join(folder, 'workspace.sqlite'))
  init(db)
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    )
    try {
      const hosts = ['127.0.0.1:' + server.address().port, 'localhost:' + server.address().port]
      const origin = req.headers.origin
      if (
        !hosts.includes(req.headers.host) ||
        (origin && !hosts.some((h) => 'http://' + h === origin) && !(dev && origin === 'http://127.0.0.1:5187'))
      )
        throw new HttpError(403, '仅限本机工作区')
      const url = new URL(req.url, 'http://127.0.0.1')
      const path = url.pathname
      if (req.method === 'GET' && path === '/api/health')
        return send(res, 200, { name: 'linggou-agentworks', version: '0.1.0' })
      if (req.method === 'GET' && path === '/api/workspace') return send(res, 200, snapshot(db))
      if (req.method === 'POST' && path === '/api/command') {
        if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, '请求格式错误')
        const buf = await readBody(req, 2 * 1024 * 1024)
        let body
        try {
          body = JSON.parse(buf.toString())
        } catch {
          throw new HttpError(400, '请求内容错误')
        }
        return send(res, 200, commit(db, body))
      }
      if (req.method === 'POST' && path === '/api/files') {
        const name = url.searchParams.get('name')?.trim()
        if (!name || name.length > 250 || /[\\/\x00-\x1F]|秘密|机密|绝密|内部|涉密|★\s*\d+\s*年/i.test(name))
          throw new HttpError(422, '不支持此文件名，请选择可用的非敏感文件')
        if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, '文件请求错误')
        const bytes = await readBody(req, MAX_FILE)
        if (!bytes.length) throw new HttpError(422, '不能上传空文件')
        const id = randomUUID()
        db.prepare('INSERT INTO files VALUES (?,?,?,?)').run(id, name, bytes.length, bytes)
        return send(res, 201, { id, name, size: bytes.length })
      }
      if (req.method === 'GET' && /^\/api\/files\/[a-f0-9-]+$/.test(path)) {
        const f = db.prepare('SELECT * FROM files WHERE id=?').get(path.slice(11))
        if (!f) throw new HttpError(404, '未找到文件')
        const img = url.searchParams.has('avatar') && /\.(jpg|jpeg|png|webp)$/i.test(f.name)
        const mime = img
          ? 'image/' + extname(f.name).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg')
          : 'application/octet-stream'
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': f.size,
          'Content-Disposition':
            (img ? 'inline' : 'attachment') +
            "; filename*=UTF-8''" +
            encodeURIComponent(f.name).replaceAll("'", '%27'),
        })
        return res.end(f.content)
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '不支持该操作')
      if (path.startsWith('/api/')) throw new HttpError(404, '接口不存在')
      const file = resolve(dist, path === '/' ? 'index.html' : '.' + path)
      if (
        !file.startsWith(resolve(dist) + sep) ||
        !mimes[extname(file)] ||
        !statSync(file, { throwIfNoEntry: false })?.isFile()
      )
        throw new HttpError(404, '未找到页面，请先执行 npm run build')
      res.writeHead(200, { 'Content-Type': mimes[extname(file)] })
      if (req.method === 'HEAD') return res.end()
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch (e) {
      const status = e instanceof DomainError ? 422 : e.status || 500
      if (status === 500) console.error(e)
      if (!res.headersSent)
        send(res, status, { error: status === 500 ? '本地服务处理失败，请检查运行日志' : e.message })
    }
  })
  server.on('close', () => db.close())
  return server
}

import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { ensure, transaction, audit } from './store.mjs'
import { fileAllowed } from './permissions.mjs'

const images = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
const allowed = new Set([
  '.txt',
  '.csv',
  '.md',
  '.json',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.doc',
  '.xls',
  '.ppt',
  '.docx',
  '.xlsx',
  '.pptx',
  '.zip',
  '.7z',
  '.rar',
  '.psd',
  '.ai',
  '.fig',
  '.sketch',
  '.mp4',
  '.mov',
  '.mp3',
  '.wav',
  '.glb',
  '.obj',
  '.fbx',
  '.dwg',
  '.dxf',
  '.blend',
  '.stl',
])
export const MAX_FILE = 50 * 1024 * 1024
export function validateName(name, viewer) {
  ensure(viewer.role !== '财务专员', 403, '此角色不可上传附件')
  ensure(
    name &&
      name.length <= 250 &&
      !/[\\/:*?"<>|\x00-\x1F\u202a-\u202e\u2066-\u2069]|秘密|机密|绝密|内部|涉密|★\s*\d+\s*年/i.test(name),
    422,
    '不支持此文件名，请选择可用的非敏感文件',
  )
  ensure(allowed.has(extname(name).toLowerCase()), 422, '暂不支持此文件格式，请使用常用文档、图片、音视频或压缩包')
}
function validImage(ext, bytes) {
  if (ext === '.png') return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  if (ext === '.jpg' || ext === '.jpeg') return bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
  if (ext === '.webp')
    return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
  return false
}
export function saveFile(db, viewer, name, bytes) {
  validateName(name, viewer)
  ensure(bytes.length, 422, '不能上传空文件')
  const ext = extname(name).toLowerCase()
  if (images[ext]) ensure(validImage(ext, bytes), 422, '图片内容与格式不一致')
  if (ext === '.pdf') ensure(bytes.subarray(0, 5).toString() === '%PDF-', 422, '请上传有效的 PDF 文件')
  if (['.docx', '.xlsx', '.pptx', '.zip'].includes(ext))
    ensure(bytes.subarray(0, 2).toString() === 'PK', 422, '文件内容与格式不一致')
  const id = randomUUID()
  return transaction(db, () => {
    if (viewer.mode === 'trial') {
      const total = db.prepare('SELECT sum(size) size FROM files').get().size || 0
      ensure(total + bytes.length <= 10 * 1024 ** 3, 413, '当前工作区附件已达 10 GB，请联系管理员')
      const count = db
        .prepare('SELECT count(*) n FROM files WHERE owner=? AND uploaded>?')
        .get(viewer.id, Date.now() - 3600000).n
      ensure(count < 120, 429, '每个账号每小时最多上传 120 个文件')
      audit(db, viewer, 'upload', id)
    }
    db.prepare('INSERT INTO files(id,name,size,content,owner,uploaded) VALUES (?,?,?,?,?,?)').run(
      id,
      name,
      bytes.length,
      bytes,
      viewer.id,
      Date.now(),
    )
    return { id, name, size: bytes.length }
  })
}
export function sendFile(db, res, viewer, id, avatar) {
  const row = db.prepare('SELECT id,name,owner,size FROM files WHERE id=?').get(id)
  ensure(row && fileAllowed(db, viewer, row), 404, '未找到可访问的文件')
  const content = db.prepare('SELECT content FROM files WHERE id=?').get(id).content
  const ext = extname(row.name).toLowerCase()
  const img = avatar && row.size <= 2097152 && validImage(ext, Buffer.from(content))
  res.writeHead(200, {
    'Content-Type': img ? images[ext] : 'application/octet-stream',
    'Content-Length': row.size,
    'Content-Disposition':
      (img ? 'inline' : 'attachment') +
      "; filename*=UTF-8''" +
      encodeURIComponent(row.name).replaceAll("'", '%27'),
  })
  return res.end(content)
}

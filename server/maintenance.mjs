import { DatabaseSync } from 'node:sqlite'
import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { ensure, getWorkspace, transaction, audit } from './store.mjs'
import { visibleFiles } from './permissions.mjs'

export function checkDatabase(source, expected = 'trial') {
  ensure(existsSync(source), 404, '找不到数据库文件')
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    ensure(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok', 422, '数据库完整性检查失败')
    ensure(!db.prepare('PRAGMA foreign_key_check').get(), 422, '存在无效的外键引用')
    const v = db.prepare('PRAGMA user_version').get().user_version
    const installation = v === 2 ? db.prepare('SELECT mode FROM installation WHERE id=1').get() : undefined
    ensure(installation?.mode === expected || (expected === 'demo' && v === 0), 422, '数据库版本或用途不匹配')
    const { revision, data: w } = getWorkspace(db)
    const refs = visibleFiles(w)
    const files = db.prepare('SELECT id,size,length(content) actual FROM files').all()
    for (const f of files) {
      ensure(f.size === f.actual, 422, '附件校验失败')
      refs.delete(f.id)
    }
    ensure(!refs.size, 422, '缺少被引用的附件')
    if (expected === 'trial') {
      ensure(db.prepare('SELECT id FROM accounts WHERE id=? AND disabled=0').get('user0'), 422, '缺少管理员账号')
      for (const a of db.prepare('SELECT id,kind FROM accounts').all()) {
        ensure(
          (a.kind === 'member' ? w.members : w.workers).some((m) => m.id === a.id),
          422,
          '账号与业务人员关联异常',
        )
      }
    }
    return {
      revision,
      projects: w.projects.length,
      tasks: w.tasks.length,
      workers: w.workers.length,
      payments: w.payments.length,
      files: files.length,
      bytes: files.reduce((s, f) => s + f.size, 0),
    }
  } finally {
    db.close()
  }
}
// VACUUM INTO gives a consistent snapshot, including data in WAL. The source is opened read-only.
export function makeBackup(source, destination, mode = 'trial') {
  source = resolve(source)
  destination = resolve(destination)
  ensure(existsSync(source), 404, '找不到数据库文件')
  ensure(!existsSync(destination), 409, '目标文件已存在，已取消写入')
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    db.prepare('VACUUM INTO ?').run(destination)
  } finally {
    db.close()
  }
  if (process.platform !== 'win32') chmodSync(destination, 0o600)
  const summary = checkDatabase(destination, mode)
  if (mode === 'trial') {
    const target = new DatabaseSync(destination)
    try {
      transaction(target, () => {
        target.exec('DELETE FROM sessions')
        target
          .prepare('UPDATE invitations SET revoked=? WHERE consumed IS NULL AND revoked IS NULL')
          .run(Date.now())
        audit(target, { id: 'system', name: '服务器管理' }, 'snapshot', '副本已清除登录会话并撤销未使用邀请')
      })
      target.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      target.close()
    }
  }
  return summary
}
export function restoreBackup(source, folder) {
  const destination = resolve(folder, 'workspace.sqlite')
  ensure(
    ![destination, destination + '-wal', destination + '-shm'].some(existsSync),
    409,
    '恢复只允许写入新的数据目录，请指定新目录',
  )
  checkDatabase(source)
  return makeBackup(source, destination)
}
export function pruneUploads(db, days, remove) {
  ensure(Number.isInteger(days) && days >= 7, 422, '保留时间至少为 7 天')
  return transaction(db, () => {
    const refs = visibleFiles(getWorkspace(db).data)
    const expired = db
      .prepare('SELECT id,size FROM files WHERE uploaded>0 AND uploaded<?')
      .all(Date.now() - 86400000 * days)
      .filter((file) => !refs.has(file.id))
    if (remove) {
      const del = db.prepare('DELETE FROM files WHERE id=?')
      for (const f of expired) del.run(f.id)
      audit(db, { id: 'system', name: '服务器管理' }, 'files.prune', String(expired.length))
    }
    return { removed: remove, files: expired.length, bytes: expired.reduce((s, f) => s + f.size, 0) }
  })
}

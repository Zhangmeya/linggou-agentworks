import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { seed } from '../domain/seed.ts'
import { admin, company } from '../domain/constants.ts'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
export function ensure(value, status, message) {
  if (!value) throw new HttpError(status, message)
}

// All writes and their audit records succeed or roll back together. No awaits inside the lock.
export function transaction(db, write) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = write()
    if (result instanceof Promise) throw Error('事务中不允许异步调用')
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
export function getWorkspace(db) {
  const row = db.prepare('SELECT revision,data FROM workspace WHERE id=1').get()
  return { revision: row.revision, data: JSON.parse(row.data) }
}
export function putWorkspace(db, snapshot) {
  snapshot.revision++
  db.prepare('UPDATE workspace SET revision=?,data=? WHERE id=1').run(
    snapshot.revision,
    JSON.stringify(snapshot.data),
  )
}
export function audit(db, actor, action, target = '') {
  db.prepare('INSERT INTO audit(at,account,actor,action,target) VALUES(?,?,?,?,?)').run(
    new Date().toISOString(),
    actor.id,
    actor.name,
    action,
    target,
  )
}
export function loadPreferences(db, id) {
  const row = db.prepare('SELECT prefs FROM accounts WHERE id=?').get(id)
  return JSON.parse(row.prefs)
}
export function attachPreferences(data, prefs) {
  data.dashboard = prefs.dashboard
  data.chats = prefs.chats
  const read = new Set(prefs.read)
  data.notices = data.notices.map((n) => ({ ...n, read: read.has(n.id) }))
}
export function savePreferences(db, id, data, previous) {
  const prefs = {
    revision: (previous.revision || 0) + 1,
    dashboard: data.dashboard,
    chats: data.chats,
    read: data.notices.filter((n) => n.read).map((n) => n.id),
  }
  db.prepare('UPDATE accounts SET prefs=? WHERE id=?').run(JSON.stringify(prefs), id)
}
export function demoUser() {
  return { id: 'user0', name: admin, company, role: '企业管理员', mode: 'demo' }
}
export function accountViewer(account, data, org) {
  const profile =
    account.kind === 'worker'
      ? data.workers.find((x) => x.id === account.id)
      : data.members.find((x) => x.id === account.id)
  ensure(profile && !account.disabled, 401, '账号已停用或不存在，请联系企业管理员')
  return {
    id: account.id,
    username: account.username,
    name: profile.name,
    role: account.kind === 'worker' ? '零工' : profile.role,
    company: org,
    mode: 'trial',
  }
}
export function createAccount(db, id, kind, username, password) {
  ensure(
    !db.prepare('SELECT id FROM accounts WHERE username=? OR id=?').get(username, id),
    409,
    '该账号已被使用，请改用其他账号或联系管理员',
  )
  db.prepare('INSERT INTO accounts(id,kind,username,password,prefs) VALUES(?,?,?,?,?)').run(
    id,
    kind,
    username,
    password,
    JSON.stringify({ read: [], chats: [], dashboard: 'classic' }),
  )
}
function trialWorkspace(initial) {
  const w = seed()
  if (!initial.samples) {
    for (const field of ['projects', 'tasks', 'workers', 'notices', 'payments', 'invoices', 'disputes', 'chats'])
      w[field] = []
    w.members = w.members.slice(0, 1)
    w.groups = ['交付组']
    w.members[0].group = w.groups[0]
    w.roles.forEach((r) => (r.own = false))
    w.templates.forEach((t) => (t.own = false))
    w.balance = 1000000
  }
  const owner = w.members[0]
  ensure(!w.members.slice(1).some((m) => m.name === initial.name), 422, '管理员名称与样例成员同名')
  for (const p of w.projects) if (p.owner === owner.name) p.owner = initial.name
  for (const t of w.tasks) if (t.creator === owner.name) t.creator = initial.name
  owner.name = initial.name
  w.settings.find((s) => s.id === 's2').name = '工作区服务'
  return w
}
export function database(folder, trial = false, initial = null) {
  const path = join(folder, 'workspace.sqlite')
  if (trial && !initial && !existsSync(path)) throw Error('内测库尚未初始化，请先运行管理命令 init')
  if (initial && existsSync(path)) throw Error('此目录已有数据库，请选择新目录。已保留原有数据。')
  const initialData = initial ? trialWorkspace(initial) : null
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  try {
    const table = (name) => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)
    const stored = table('installation') && db.prepare('SELECT * FROM installation WHERE id=1').get()
    if ((stored && stored.mode !== (trial ? 'trial' : 'demo')) || (!stored && trial && !initial))
      throw Error('工作区类型不匹配，内测数据与本机演示必须使用不同目录')
    if (db.prepare('PRAGMA user_version').get().user_version > 2) throw Error('数据库版本高于当前服务，已停止启动')
    if (
      trial &&
      !initial &&
      (!table('accounts') || !db.prepare('SELECT id FROM accounts WHERE id=?').get('user0'))
    )
      throw Error('内测库缺少初始管理员，请从备份恢复')
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
    transaction(db, () => {
      db.exec(
        'CREATE TABLE IF NOT EXISTS installation(id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL, company TEXT NOT NULL, samples INTEGER NOT NULL)',
      )
      db.prepare('INSERT OR IGNORE INTO installation VALUES (1,?,?,?)').run(
        trial ? 'trial' : 'demo',
        initial?.company || company,
        initial ? Number(initial.samples) : 1,
      )
      db.exec(
        'CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL)',
      )
      db.exec(
        'CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, content BLOB NOT NULL)',
      )
      const columns = db
        .prepare('PRAGMA table_info(files)')
        .all()
        .map((x) => x.name)
      if (!columns.includes('owner')) db.exec("ALTER TABLE files ADD COLUMN owner TEXT NOT NULL DEFAULT 'user0'")
      if (!columns.includes('uploaded'))
        db.exec('ALTER TABLE files ADD COLUMN uploaded INTEGER NOT NULL DEFAULT 0')
      db.exec(
        'CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,kind TEXT NOT NULL,username TEXT UNIQUE NOT NULL,password TEXT NOT NULL,disabled INTEGER DEFAULT 0 NOT NULL,prefs TEXT NOT NULL,lastLogin TEXT)',
      )
      db.exec(
        'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expiry INTEGER NOT NULL,touched INTEGER NOT NULL)',
      )
      db.exec('CREATE INDEX IF NOT EXISTS session_idx ON sessions(account)')
      db.exec(
        'CREATE TABLE IF NOT EXISTS invitations(id TEXT PRIMARY KEY,hash TEXT NOT NULL UNIQUE,label TEXT NOT NULL,scope TEXT NOT NULL,memberId TEXT NOT NULL,taskId TEXT NOT NULL,createdBy TEXT NOT NULL,expires INTEGER NOT NULL,consumed INTEGER,revoked INTEGER)',
      )
      db.exec(
        'CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at TEXT NOT NULL,account TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL)',
      )
      if (!db.prepare('SELECT 1 FROM workspace').get()) {
        if (trial && !initialData) throw Error('内测库缺少工作区记录，请从备份恢复')
        db.prepare('INSERT INTO workspace VALUES (1,1,?)').run(JSON.stringify(initialData || seed()))
      }
      if (initial) {
        createAccount(db, 'user0', 'member', initial.username, initial.passwordHash)
        audit(db, { id: 'user0', name: initial.name }, 'init', initial.samples ? '内测样例' : '空白业务库')
      }
      db.exec(
        'CREATE TABLE IF NOT EXISTS command_receipts(account TEXT NOT NULL, request_id TEXT NOT NULL, digest TEXT NOT NULL, result TEXT, saved_at INTEGER NOT NULL, PRIMARY KEY(account,request_id))',
      )
      db.exec('CREATE INDEX IF NOT EXISTS receipt_age_idx ON command_receipts(saved_at)')
      db.exec('PRAGMA user_version=2')
    })
    return db
  } catch (err) {
    db.close()
    throw err
  }
}

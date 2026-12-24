import { createHash, randomBytes, scrypt, timingSafeEqual, randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { inviteCode } from '../domain/constants.ts'
import { workerInput } from '../domain/model.ts'
import { apply } from '../domain/service.ts'
import {
  demoUser,
  accountViewer,
  getWorkspace,
  putWorkspace,
  ensure,
  audit,
  createAccount,
  transaction,
  database,
} from './store.mjs'

const derive = promisify(scrypt)
const KDF = { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }
const SESSION_MS = 8 * 3600 * 1000
const IDLE_MS = 60 * 60 * 1000
const INVITE_MS = 72 * 3600 * 1000
const token = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest('hex')
const accountName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.@-]{2,63}$/)
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\x00-\x1F]+$/)
const validPassword = z
  .string()
  .min(12)
  .max(128)
  .refine((v) => v.trim().length >= 12 && new Set(v).size >= 5)
const loginForm = z.object({ username: accountName, password: z.string().min(1).max(128) })
const signupForm = z.object({
  username: accountName,
  password: validPassword,
  code: z.string().max(100),
  data: workerInput.optional(),
})
const accountMessage = '账号请使用 3 至 64 位英文、数字或 . _ @ -，首位为字母或数字'
const passwordMessage = '密码需为 12 至 128 位，并包含至少 5 种不同字符'
function credentials(form) {
  ensure(accountName.safeParse(form?.username).success, 422, accountMessage)
  ensure(
    validPassword.safeParse(form.password).success &&
      form.password.toLowerCase() !== form.username.trim().toLowerCase(),
    422,
    passwordMessage,
  )
}
export async function passwordHash(password) {
  ensure(validPassword.safeParse(password).success, 422, passwordMessage)
  const salt = randomBytes(16)
  const hash = await derive(password, salt, 64, KDF)
  return ['scrypt-v1', salt.toString('hex'), hash.toString('hex')].join(':')
}
async function verifyPassword(password, stored) {
  const [tag, salt, hash] = (stored || '').split(':')
  const result = await derive(password, salt ? Buffer.from(salt, 'hex') : Buffer.alloc(16), 64, KDF)
  return tag === 'scrypt-v1' && hash?.length === 128 && timingSafeEqual(result, Buffer.from(hash, 'hex'))
}
export async function initTrial(folder, options) {
  credentials(options)
  ensure(
    label.safeParse(options.company).success && label.safeParse(options.name).success,
    422,
    '请填写企业与管理员名称，最多 80 字',
  )
  const initial = {
    username: accountName.parse(options.username),
    passwordHash: await passwordHash(options.password),
    company: options.company.trim(),
    name: options.name.trim(),
    samples: options.samples === true,
  }
  const db = database(folder, true, initial)
  db.close()
}

export function revokeSessions(db, id) {
  db.prepare('DELETE FROM sessions WHERE account=?').run(id)
}
export function resetPassword(db, username, hash) {
  const account = db.prepare('SELECT * FROM accounts WHERE username=?').get(username.trim().toLowerCase())
  ensure(account, 404, '未找到该账号')
  db.prepare('UPDATE accounts SET password=? WHERE id=?').run(hash, account.id)
  revokeSessions(db, account.id)
  audit(db, { id: 'system', name: '服务器管理' }, 'reset', account.id)
}
export function createSecurity(db, trial, origin, offline = false) {
  const org = db.prepare('SELECT company FROM installation').get().company
  const https = origin?.startsWith('https://')
  const cookie = https ? '__Host-aw_trial' : offline ? 'aw_offline' : origin ? 'aw_intranet' : 'aw_trial'
  const attempts = new Map()
  const byId = (id) => db.prepare('SELECT * FROM accounts WHERE id=?').get(id)
  const parseCookie = (req) => {
    const literal = (req.headers.cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookie + '='))
    return literal?.slice(cookie.length + 1) || ''
  }
  function session(req, required = true, write = false) {
    if (!trial) return { viewer: demoUser(), csrf: '' }
    const hash = digest(parseCookie(req))
    const record = db.prepare('SELECT * FROM sessions WHERE token=?').get(hash)
    const now = Date.now()
    if (!record || record.expiry <= now || record.touched <= now - IDLE_MS) {
      if (record) db.prepare('DELETE FROM sessions WHERE token=?').run(hash)
      ensure(!required, 401, '登录已失效，请重新登录')
      return null
    }
    if (write) ensure(req.headers['x-aw-csrf'] === record.csrf, 403, '登录状态有变化，请刷新后重试')
    const viewer = accountViewer(byId(record.account), getWorkspace(db).data, org)
    if (record.touched < now - 30000 && req.headers['x-aw-background'] !== '1')
      db.prepare('UPDATE sessions SET touched=? WHERE token=?').run(now, hash)
    return { viewer, csrf: record.csrf }
  }
  function setCookie(res, value) {
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
        (value ? SESSION_MS / 1000 : 0) +
        (https ? '; Secure' : ''),
    )
  }
  function newSession(req, res, viewer) {
    const now = Date.now(),
      value = token(),
      csrf = token()
    db.prepare('DELETE FROM sessions WHERE token=? OR expiry<=? OR touched<=?').run(
      digest(parseCookie(req)),
      now,
      now - IDLE_MS,
    )
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(digest(value), viewer.id, csrf, now + SESSION_MS, now)
    db.prepare('UPDATE accounts SET lastLogin=? WHERE id=?').run(new Date(now).toISOString(), viewer.id)
    audit(db, viewer, 'login')
    setCookie(res, value)
    return { viewer, csrf }
  }
  function throttle(key, limit) {
    const now = Date.now()
    if (attempts.size > 1000) for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k)
    let item = attempts.get(key)
    if (!item || item.until <= now) {
      ensure(attempts.size < 5000, 429, '请求过于频繁，请稍后再试')
      item = { until: now + 5 * 60 * 1000, count: 0 }
      attempts.set(key, item)
    }
    ensure(++item.count <= limit, 429, '操作过于频繁，请在 5 分钟后重试')
  }
  let pending = 0
  async function limited(operation) {
    ensure(pending < 3, 429, '当前登录人数较多，请稍后重试')
    pending++
    try {
      return await operation()
    } finally {
      pending--
    }
  }
  function invitation(code) {
    ensure(typeof code === 'string' && code.length <= 100, 422, '请填写邀请码')
    const row = db
      .prepare('SELECT * FROM invitations WHERE hash=? AND consumed IS NULL AND revoked IS NULL AND expires>?')
      .get(digest(code.trim()), Date.now())
    ensure(row, 410, '该邀请已失效、被撤销或已使用，请联系邀请人')
    const w = getWorkspace(db).data
    const member = row.memberId ? w.members.find((m) => m.id === row.memberId) : undefined
    const task = row.taskId ? w.tasks.find((t) => t.id === row.taskId) : undefined
    if (row.memberId) ensure(member && !byId(row.memberId), 410, '该成员已开通账号或已失效')
    if (row.taskId)
      ensure(
        task && !task.archived && task.state === '招募中' && task.assigned.length < task.people,
        410,
        '该任务已停止招募',
      )
    return { row, member, task, w }
  }
  function preview(code) {
    const { member, task, w } = invitation(code)
    const data = { company: org, roles: member ? [] : w.roles.map((r) => r.name) }
    if (member) data.member = { name: member.name, role: member.role }
    if (task) {
      const { id, name, fee, start, due, location, city, requirements, desc } = task
      data.task = {
        id,
        name,
        fee,
        start,
        due,
        location,
        city,
        requirements,
        desc,
        role: w.roles.find((r) => r.id === task.roleId)?.name || '',
      }
    }
    return data
  }
  const consume = (id) => db.prepare('UPDATE invitations SET consumed=? WHERE id=?').run(Date.now(), id)
  function staff(viewer) {
    ensure(['企业管理员', '项目负责人'].includes(viewer.role), 403, '无邀请权限')
    return viewer.role === '企业管理员'
  }
  function createInvite(viewer, body) {
    const manager = staff(viewer)
    const { memberId = '', taskId = '' } = body
    ensure(
      typeof memberId === 'string' && typeof taskId === 'string' && !(memberId && taskId),
      422,
      '邀请参数错误',
    )
    const { data } = getWorkspace(db)
    const task = data.tasks.find((t) => t.id === taskId)
    const member = data.members.find((m) => m.id === memberId)
    if (memberId) {
      ensure(manager, 403, '仅企业管理员可邀请成员')
      ensure(member && !byId(memberId), 422, '成员不存在或已有账号')
      db.prepare('UPDATE invitations SET revoked=? WHERE memberId=? AND revoked IS NULL AND consumed IS NULL').run(
        Date.now(),
        memberId,
      )
    }
    if (taskId) ensure(task && task.state === '招募中' && !task.archived, 422, '该任务已停止招募')
    ensure(
      db
        .prepare(
          'SELECT count(*) n FROM invitations WHERE createdBy=? AND consumed IS NULL AND revoked IS NULL AND expires>?',
        )
        .get(viewer.id, Date.now()).n < 200,
      422,
      '有效邀请过多，请先撤销不再需要的邀请',
    )
    const code = randomBytes(18).toString('base64url')
    const row = {
      id: randomUUID(),
      label: code.slice(0, 5) + '…',
      scope: member ? '成员 · ' + member.name : task ? '任务 · ' + task.name : '加入零工库',
      memberId,
      taskId,
      createdBy: viewer.id,
      expires: Date.now() + INVITE_MS,
    }
    db.prepare(
      'INSERT INTO invitations(id,hash,label,scope,memberId,taskId,createdBy,expires) VALUES(?,?,?,?,?,?,?,?)',
    ).run(row.id, digest(code), row.label, row.scope, memberId, taskId, viewer.id, row.expires)
    audit(db, viewer, 'invite.create', row.scope)
    return { ...row, code }
  }
  function list(viewer) {
    const all = staff(viewer)
    return db
      .prepare(
        'SELECT id,label,scope,memberId,taskId,createdBy,expires FROM invitations WHERE consumed IS NULL AND revoked IS NULL AND expires>? ORDER BY expires DESC',
      )
      .all(Date.now())
      .filter((r) => all || (r.createdBy === viewer.id && !r.memberId))
  }
  function overview(viewer) {
    ensure(viewer.role === '企业管理员', 403, '仅企业管理员可管理账号')
    const { data } = getWorkspace(db)
    return {
      accounts: db
        .prepare('SELECT id,kind,username,disabled,lastLogin FROM accounts ORDER BY rowid')
        .all()
        .map((a) => {
          const u =
            a.kind === 'worker' ? data.workers.find((p) => p.id === a.id) : data.members.find((m) => m.id === a.id)
          return {
            id: a.id,
            name: u?.name || '已移除',
            role: a.kind === 'worker' ? '零工' : u?.role,
            username: a.username,
            disabled: !!a.disabled,
            lastLogin: a.lastLogin,
          }
        }),
      events: db.prepare('SELECT id,at,actor,action,target FROM audit ORDER BY id DESC LIMIT 200').all(),
    }
  }
  async function action(path, body, req, res) {
    const ip = req.socket.remoteAddress
    if (path === '/api/login') {
      const parsed = loginForm.safeParse(body)
      ensure(parsed.success, 401, '账号或密码错误')
      const { username, password } = parsed.data
      const bucket = 'login:' + username
      throttle(bucket, 8)
      throttle('auth:' + ip, 180)
      const account = db.prepare('SELECT * FROM accounts WHERE username=?').get(username)
      const ok = await limited(() => verifyPassword(password, account?.password))
      return transaction(db, () => {
        // A password reset in the management process must invalidate any pending verification.
        const current = account && byId(account.id)
        ensure(
          ok && current && !current.disabled && current.password === account.password,
          401,
          '账号或密码错误或账号已停用',
        )
        attempts.delete(bucket)
        return newSession(req, res, accountViewer(current, getWorkspace(db).data, org))
      })
    }
    if (path === '/api/invitations/check') {
      throttle('check:' + ip, 240)
      return preview(body.code)
    }
    if (path === '/api/register') {
      throttle('register:' + ip, 60)
      ensure(!session(req, false), 409, '请先退出当前账号，再使用邀请')
      const { member } = invitation(body.code)
      credentials(body)
      const parsed = signupForm.safeParse(body)
      ensure(parsed.success, 422, '请核对入库信息')
      const { data, username, password, code } = parsed.data
      ensure(member || (data && !data.samples?.length), 422, '请填写零工资料，注册后可添加作品')
      const hash = await limited(() => passwordHash(password))
      return transaction(db, () => {
        const { row, member } = invitation(code)
        const snap = getWorkspace(db)
        const id = member
          ? member.id
          : apply(snap.data, { type: 'worker.join', data, code: inviteCode, taskId: row.taskId || undefined })
        createAccount(db, id, member ? 'member' : 'worker', username, hash)
        consume(row.id)
        // A member already belongs to the workspace. Activating the account
        // changes authentication only, so leave other users' forms current.
        if (!member) putWorkspace(db, snap)
        const viewer = accountViewer(byId(id), snap.data, org)
        audit(db, viewer, 'register', row.scope)
        return newSession(req, res, viewer)
      })
    }
    const { viewer } = session(req, true, true)
    if (path === '/api/logout') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(digest(parseCookie(req)))
      setCookie(res, '')
      audit(db, viewer, 'logout')
      return { ok: true }
    }
    if (path === '/api/password') {
      throttle('password:' + viewer.id, 8)
      credentials({ username: viewer.username, password: body.password })
      ensure(
        typeof body.current === 'string' && body.current.length <= 128 && body.current !== body.password,
        422,
        '请输入当前密码，并设置不同的新密码',
      )
      const account = byId(viewer.id)
      const hash = await limited(async () => {
        ensure(await verifyPassword(body.current, account.password), 422, '当前密码不正确')
        return passwordHash(body.password)
      })
      return transaction(db, () => {
        session(req, true, true)
        revokeSessions(db, viewer.id)
        db.prepare('UPDATE accounts SET password=? WHERE id=?').run(hash, viewer.id)
        audit(db, viewer, 'password')
        return newSession(req, res, viewer)
      })
    }
    if (path === '/api/invitations') return transaction(db, () => createInvite(viewer, body))
    if (path === '/api/invitations/revoke') {
      const row = list(viewer).find((r) => r.id === body.id)
      ensure(row, 404, '未找到有效邀请')
      db.prepare('UPDATE invitations SET revoked=? WHERE id=?').run(Date.now(), row.id)
      audit(db, viewer, 'invite.revoke', row.scope)
      return { ok: true }
    }
    if (path === '/api/invitations/accept') {
      ensure(viewer.role === '零工', 403, '请用零工账号报名')
      return transaction(db, () => {
        const { row, task } = invitation(body.code)
        ensure(task, 422, '此邀请仅用于新账号入库')
        const snap = getWorkspace(db)
        apply(
          snap.data,
          { type: 'task.apply', code: inviteCode, workerId: viewer.id, taskId: task.id },
          undefined,
          viewer,
        )
        consume(row.id)
        putWorkspace(db, snap)
        audit(db, viewer, 'task.apply', task.name)
        return { ok: true }
      })
    }
    if (path === '/api/accounts/status') {
      ensure(viewer.role === '企业管理员', 403, '仅企业管理员可管理账号')
      ensure(
        typeof body.id === 'string' &&
          typeof body.disabled === 'boolean' &&
          body.id !== viewer.id &&
          body.id !== 'user0',
        422,
        '不可变更此账号',
      )
      ensure(byId(body.id), 404, '账号不存在')
      return transaction(db, () => {
        db.prepare('UPDATE accounts SET disabled=? WHERE id=?').run(Number(body.disabled), body.id)
        revokeSessions(db, body.id)
        if (body.disabled)
          db.prepare('UPDATE invitations SET revoked=? WHERE createdBy=? AND consumed IS NULL').run(
            Date.now(),
            body.id,
          )
        audit(db, viewer, body.disabled ? 'disable' : 'enable', body.id)
        return { ok: true }
      })
    }
    ensure(false, 404, '接口不存在')
  }
  return { session, action, list, overview, org }
}

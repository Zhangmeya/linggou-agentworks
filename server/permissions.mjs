import { createHash } from 'node:crypto'
import { commandSchema } from '../domain/model.ts'
import { apply } from '../domain/service.ts'
import {
  ensure,
  HttpError,
  transaction,
  getWorkspace,
  putWorkspace,
  audit,
  loadPreferences,
  attachPreferences,
  savePreferences,
} from './store.mjs'
import { revokeSessions } from './auth.mjs'
import { emptyTask } from '../domain/helpers.ts'

const managers = new Set([
  'task.assign',
  'project.save',
  'milestone.save',
  'milestone.toggle',
  'archive',
  'task.save',
  'role.save',
  'role.remove',
  'template.save',
  'notice.read',
  'dashboard',
  'chat',
  'dispute.create',
  'dispute.resolve',
])
const personal = new Set(['dashboard', 'chat', 'notice.read'])
const canOperate = (viewer) => ['企业管理员', '项目负责人'].includes(viewer.role)

export function authorize(w, viewer, c) {
  if (viewer.mode === 'demo') return
  const admin = viewer.role === '企业管理员'
  const manager = viewer.role === '项目负责人'
  const finance = viewer.role === '财务专员'
  const worker = viewer.role === '零工'
  if (c.type === 'worker.join' || c.type === 'task.apply') throw new HttpError(403, '请使用单次邀请链接注册和报名')
  if (c.type === 'worker.profile') return ensure(worker, 403, '仅本人可以编辑零工资料')
  if (c.type === 'member.save') {
    ensure(admin, 403, '仅企业管理员可管理成员')
    ensure(['企业管理员', '项目负责人', '财务专员'].includes(c.role), 422, '不支持该成员角色')
    ensure(
      c.id !== viewer.id || (viewer.name === c.name && viewer.role === c.role),
      422,
      '不能修改本人的名称和角色',
    )
  }
  if (c.type === 'task.action') {
    if (c.action === 'pay') {
      ensure(!c.text && !c.files?.length, 422, '结算不能附带额外内容')
      return ensure(admin || finance, 403, '仅管理员或财务专员可确认模拟付款')
    }
    if (admin || manager) return
    if (worker && ['submit', 'log', 'punch'].includes(c.action)) {
      const t = w.tasks.find((t) => t.id === c.id && t.assigned.includes(viewer.id))
      return ensure(t && t.state === '进行中' && !t.archived, 403, '只能操作本人正在执行的任务')
    }
  }
  if (worker && c.type === 'dispute.create')
    return ensure(
      w.tasks.some((t) => t.id === c.taskId && t.assigned.includes(viewer.id)),
      403,
      '仅可就本人参与的任务发起争议',
    )
  if (
    admin ||
    (manager && (managers.has(c.type) || (c.type === 'term' && c.entity === 'skills'))) ||
    (finance && c.type === 'invoice.save')
  )
    return
  throw new HttpError(403, '当前账号无此操作权限')
}
function blank() {
  return {
    projects: [],
    tasks: [],
    workers: [],
    notices: [],
    payments: [],
    groups: [],
    skills: [],
    roles: [],
    templates: [],
    balance: 0,
    disputes: [],
    members: [],
    settings: [],
    invoices: [],
    chats: [],
    dashboard: 'classic',
  }
}
// Use explicit field lists for worker and finance views. No other profiles, drafts or unrelated files.
export function scoped(w, viewer) {
  if (viewer.mode === 'demo' || viewer.role === '企业管理员') return w
  if (viewer.role === '项目负责人')
    return {
      ...w,
      invoices: [],
      credits: [],
      settings: w.settings
        .filter((s) => ['s0', 's1'].includes(s.id))
        .map((s) => ({ id: s.id, enabled: s.enabled, type: s.type, name: '', desc: '' })),
      payments: w.payments.map((p) => ({ ...p, person: '' })),
    }
  if (viewer.role === '财务专员') {
    const tasks = w.tasks
      .filter((t) => ['进行中', '验收中', '待付款', '已完成'].includes(t.state))
      .map((t) => ({
        ...emptyTask(),
        id: t.id,
        code: t.code,
        name: t.name,
        fee: t.fee,
        budget: t.budget,
        people: t.people,
        assigned: t.assigned,
        applicants: [],
        state: t.state,
        created: t.created,
        archived: t.archived,
        done: 0,
        creator: '',
        risk: '低',
        punches: [],
        logs: t.logs
          .filter((l) => l.kind === 'approve' || l.text.startsWith('验收通过'))
          .slice(0, 1)
          .map((l) => ({ at: l.at, text: '验收通过' })),
      }))
    const payees = new Set(tasks.filter((t) => t.state === '待付款').flatMap((t) => t.assigned))
    const workers = w.workers.filter((p) => payees.has(p.id)).map((p) => ({ id: p.id, name: p.name }))
    return {
      ...blank(),
      tasks,
      workers,
      payments: w.payments,
      credits: w.credits || [],
      invoices: w.invoices,
      balance: w.balance,
      disputes: w.disputes.filter((d) => !d.result).map((d) => ({ id: d.id, taskId: d.taskId, result: '' })),
    }
  }
  ensure(viewer.role === '零工', 403, '账号权限无效')
  const tasks = w.tasks
    .filter((t) => t.assigned.includes(viewer.id) || t.applicants.includes(viewer.id))
    .map((t) => {
      const assigned = t.assigned.includes(viewer.id)
      return {
        ...emptyTask(),
        name: t.name,
        id: t.id,
        code: t.code,
        created: t.created,
        state: t.state,
        archived: t.archived,
        desc: t.desc,
        requirements: t.requirements,
        city: t.city,
        location: t.location,
        start: t.start,
        due: t.due,
        mode: t.mode,
        fee: t.fee,
        roleId: t.roleId,
        creator: '',
        assigned: assigned ? [viewer.id] : [],
        applicants: assigned ? [] : [viewer.id],
        risk: '低',
        done: assigned ? t.done : 0,
        points: assigned ? t.points : [],
        files: assigned ? t.files : [],
        punches: assigned ? t.punches.filter((l) => l.actorId === viewer.id) : [],
        logs: assigned
          ? t.logs
              .filter((l) => ['point', 'submit', 'return', 'approve', 'log'].includes(l.kind))
              .map((l) => ({
                at: l.at,
                kind: l.kind,
                text: l.text,
                files: l.files,
                actor: l.actorId === viewer.id ? '我' : '协作成员',
              }))
          : [],
      }
    })
  const assignedIds = new Set(tasks.filter((t) => t.assigned.length).map((t) => t.id))
  return {
    ...blank(),
    tasks,
    workers: w.workers.filter((p) => p.id === viewer.id),
    roles: w.roles.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      avatar: r.avatar,
      skills: [],
      desc: '',
      own: false,
    })),
    disputes: w.disputes.filter((d) => assignedIds.has(d.taskId)),
  }
}
export function visibleFiles(w) {
  const ids = new Set()
  const add = (rows) => rows?.forEach((f) => ids.add(f.id))
  for (const t of w.tasks) {
    add(t.files)
    t.logs.forEach((l) => add(l.files))
  }
  for (const r of w.roles) if (r.image) ids.add(r.image)
  for (const p of w.workers) add(p.samples)
  return ids
}
export function fileAllowed(db, viewer, file) {
  if (viewer.mode === 'demo' || viewer.id === file.owner) return true
  return visibleFiles(scoped(getWorkspace(db).data, viewer)).has(file.id)
}
function present(db, viewer, snapshot, id) {
  let preferencesRevision = 0
  if (viewer.mode === 'trial' && canOperate(viewer)) {
    const prefs = loadPreferences(db, viewer.id)
    preferencesRevision = prefs.revision || 0
    attachPreferences(snapshot.data, prefs)
    if (viewer.role === '项目负责人')
      for (const thread of snapshot.data.chats)
        for (const msg of thread.messages) {
          msg.links = msg.links.filter((link) => link.url !== '/finance')
        }
  }
  return { revision: snapshot.revision, preferencesRevision, viewer, data: scoped(snapshot.data, viewer), id }
}
export const snapshotFor = (db, viewer) => present(db, viewer, getWorkspace(db))

export function commit(db, body, viewer) {
  const parsed = commandSchema.safeParse(body?.command)
  if (!parsed.success) {
    const problem = parsed.error.issues[0]
    throw new HttpError(
      422,
      /[\u4e00-\u9fa5]/.test(problem.message) ? problem.message : '表单中有无效内容，请核对必填项、字数和数值范围',
    )
  }
  const c = parsed.data
  const { requestId } = body
  if (requestId !== undefined)
    ensure(
      typeof requestId === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(requestId),
      422,
      '无效的操作编号，请刷新后重试',
    )
  const digest = requestId ? createHash('sha256').update(JSON.stringify(c)).digest('hex') : null
  return transaction(db, () => {
    const snap = getWorkspace(db)
    const w = snap.data
    // A response may be lost after commit. A retry reads the current, scoped view
    // and the original result id without running the mutation or audit a second time.
    if (requestId) {
      const prior = db
        .prepare('SELECT digest,result FROM command_receipts WHERE account=? AND request_id=?')
        .get(viewer.id, requestId)
      if (prior) {
        ensure(prior.digest === digest, 409, '操作编号已用于其他内容，请核对最新记录')
        return present(db, viewer, snap, prior.result ?? undefined)
      }
    }
    authorize(w, viewer, c)
    const own = viewer.mode === 'trial' && personal.has(c.type)
    if (!own || (c.type === 'notice.read' && !c.id))
      ensure(body.revision === snap.revision, 409, '工作区刚刚更新，已加载最新数据，请检查后重试')
    const prefs = own ? loadPreferences(db, viewer.id) : undefined
    if (own) attachPreferences(w, prefs)
    if (viewer.mode === 'trial' && c.type === 'member.save' && c.id) {
      const member = w.members.find((m) => m.id === c.id)
      if (member && (member.name !== c.name || member.role !== c.role)) {
        revokeSessions(db, member.id)
        db.prepare('UPDATE invitations SET revoked=? WHERE (memberId=? OR createdBy=?) AND consumed IS NULL').run(
          Date.now(),
          member.id,
          member.id,
        )
      }
    }
    if (viewer.mode === 'trial' && c.type === 'task.assign')
      ensure(
        !db.prepare('SELECT disabled FROM accounts WHERE id=?').get(c.workerId)?.disabled,
        422,
        '该零工账号已停用',
      )
    let accessible
    const id = apply(
      w,
      c,
      (file) => {
        const row = db
          .prepare('SELECT id,owner,name,size FROM files WHERE id=?')
          .get(typeof file === 'string' ? file : file.id)
        if (!row) return false
        if (viewer.mode === 'trial' && row.owner !== viewer.id) {
          if (!canOperate(viewer)) return false
          accessible ??= visibleFiles(scoped(w, viewer))
          if (!accessible.has(row.id)) return false
        }
        return typeof file === 'string'
          ? /\.(jpg|jpeg|png|webp)$/i.test(row.name) && row.size <= 2097152
          : row.name === file.name && row.size === file.size
      },
      viewer.mode === 'trial' ? viewer : undefined,
    )
    // Personal interactions use their own version. They never invalidate another member's form.
    if (
      viewer.mode === 'trial' &&
      (c.type === 'task.assign' || c.type === 'task.save' || (c.type === 'archive' && c.entity === 'task'))
    ) {
      const task = w.tasks.find((row) => row.id === id)
      if (task && (task.state !== '招募中' || task.archived || task.assigned.length >= task.people)) {
        db.prepare('UPDATE invitations SET revoked=? WHERE taskId=? AND consumed IS NULL AND revoked IS NULL').run(
          Date.now(),
          task.id,
        )
      }
    }
    if (own) savePreferences(db, viewer.id, w, prefs)
    else putWorkspace(db, snap)
    if (requestId) {
      const now = Date.now()
      db.prepare('DELETE FROM command_receipts WHERE saved_at<?').run(now - 86400000)
      db.prepare('INSERT INTO command_receipts VALUES(?,?,?,?,?)').run(
        viewer.id,
        requestId,
        digest,
        id ?? null,
        now,
      )
    }
    if (viewer.mode === 'trial')
      audit(db, viewer, c.type === 'task.action' ? 'task.' + c.action : c.type, id || '')
    return present(db, viewer, snap, id)
  })
}

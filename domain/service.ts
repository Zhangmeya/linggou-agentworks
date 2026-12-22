import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Command, Notice, Task, Workspace, Attachment } from './model.ts'
import { admin as defaultAdmin, inviteCode } from './model.ts'
import { checkPoints, day, money, settlement, validateTask } from './helpers.ts'
import { reply } from './assistant.ts'

export class DomainError extends Error {}
const key = () => randomUUID()
function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new DomainError(message)
}
function byId<T extends { id: string }>(rows: T[], id: string) {
  const item = rows.find((row) => row.id === id)
  requireValue(item, '记录不存在，请刷新后重试')
  return item
}
const numberFor = (prefix: string, n: number) =>
  prefix + '-' + day().replaceAll('-', '') + '-' + String(n + 1).padStart(3, '0')

// Apply one validated command to a fresh snapshot inside the SQLite transaction.
export function apply(
  w: Workspace,
  c: Command,
  hasFile: (file: Attachment | string) => boolean = () => false,
  actor?: { name: string; id: string },
) {
  const admin = actor?.name || defaultAdmin
  const at = new Date().toISOString()
  function checkSkills(selected: string[]) {
    requireValue(new Set(selected).size === selected.length, '请勿重复选择技能标签')
    const missing = selected.filter((name) => !w.skills.includes(name))
    requireValue(!missing.length, '请移除已失效的技能标签「' + missing.join('、') + '」')
  }
  function notice(title: string, text: string, url: string, kind: Notice['kind'] = '新') {
    w.notices.unshift({ id: key(), title, text, url, kind, read: false, at })
  }
  function log(t: Task, text: string, files?: Attachment[]) {
    t.logs.unshift({
      at,
      text,
      files,
      ...(actor ? { actor: admin, actorId: actor.id } : {}),
      kind: c.type === 'task.action' ? c.action : c.type,
    })
  }
  function checkFiles(files: Attachment[]) {
    requireValue(
      files.every((f) => hasFile(f)),
      '部分附件不可用，请重新上传',
    )
  }
  function applyForTask(taskId: string, workerId: string, workerName: string) {
    const task = byId(w.tasks, taskId)
    requireValue(
      !task.archived && task.state === '招募中' && task.assigned.length < task.people,
      '此任务已停止招募，请选择其他任务',
    )
    requireValue(!task.assigned.includes(workerId), '已是该任务的执行人')
    requireValue(!task.applicants.includes(workerId), '已提交报名，请等待审核')
    task.applicants.push(workerId)
    log(task, workerName + ' 提交了报名')
    notice(task.name, workerName + ' 已报名，等待审核', '/tasks/' + task.id, '待')
  }
  switch (c.type) {
    case 'project.save': {
      const data = c.data
      requireValue(
        w.members.some((m) => m.name === data.owner),
        '请选择项目负责人',
      )
      requireValue(!data.group || w.groups.includes(data.group), '用户组不存在')
      if (c.id) {
        const p = byId(w.projects, c.id)
        requireValue(!p.archived, '请先恢复已归档项目')
        if (data.status === '已完成') {
          requireValue(
            p.milestones.every((m) => m.done),
            '项目仍有未完成的里程碑',
          )
          requireValue(
            !w.tasks.some((t) => t.projectId === p.id && !t.archived && t.state !== '已完成'),
            '请先完成该项目下的任务',
          )
        }
        Object.assign(p, data)
        return p.id
      }
      const id = key()
      w.projects.unshift({
        ...data,
        id,
        code: numberFor('PRJ', w.projects.length),
        milestones: [],
        archived: false,
      })
      notice(data.name, '项目已创建 · ' + data.owner, '/projects/' + id)
      return id
    }
    case 'milestone.save':
    case 'milestone.toggle': {
      const p = byId(w.projects, c.projectId)
      requireValue(!p.archived && p.status !== '已完成', '请先恢复项目或调整项目状态')
      if (c.type === 'milestone.toggle') {
        const m = byId(p.milestones, c.id)
        m.done = !m.done
        notice(m.name, m.done ? '已完成里程碑' : '已重新打开里程碑', '/projects/' + p.id)
        return m.id
      }
      if (c.id) {
        Object.assign(byId(p.milestones, c.id), c.data)
        return c.id
      }
      const id = key()
      p.milestones.push({ ...c.data, id, done: false })
      return id
    }
    case 'archive': {
      const item = c.entity === 'project' ? byId(w.projects, c.id) : byId(w.tasks, c.id)
      if (c.archived && c.entity === 'project') {
        requireValue(
          !w.tasks.some((t) => t.projectId === c.id && !t.archived && t.state !== '已完成'),
          '请先完成或归档该项目的未完成任务',
        )
      }
      if (!c.archived && c.entity === 'task') {
        const t = byId(w.tasks, c.id)
        const p = w.projects.find((p) => p.id === t.projectId)
        requireValue(
          !p?.archived && (p?.status !== '已完成' || t.state === '已完成'),
          '请先恢复项目并调整项目状态',
        )
      }
      if (c.archived && c.entity === 'task')
        requireValue(!w.disputes.some((d) => d.taskId === c.id && !d.result), '请先解决相关争议')
      item.archived = c.archived
      return c.id
    }
    case 'task.save': {
      const data = c.data
      const prev = c.id ? byId(w.tasks, c.id) : undefined
      requireValue(!prev?.archived, '请先恢复已归档任务')
      if (prev) requireValue(['招募中', '草稿', '进行中'].includes(prev.state), '验收、结算或已完成的任务不能修改')
      requireValue(!c.draft || !prev || prev.state === '草稿', '已发布任务不能转为草稿')
      if (!c.draft) {
        for (const step of [0, 1, 2]) {
          const invalid = validateTask(data, step)
          requireValue(!invalid, invalid)
        }
      }
      if (data.projectId) {
        const project = byId(w.projects, data.projectId)
        requireValue(
          (!project.archived && project.status !== '已完成') || prev?.projectId === data.projectId,
          '项目当前不能关联新任务',
        )
        if (data.milestoneId) byId(project.milestones, data.milestoneId)
      } else requireValue(!data.milestoneId, '请先关联项目')
      if (data.roleId) byId(w.roles, data.roleId)
      checkSkills(data.skills)
      if (data.templateId) byId(w.templates, data.templateId)
      if (data.group) requireValue(w.groups.includes(data.group), '用户组不存在')
      checkFiles(data.files)
      if (prev && prev.assigned.length) {
        requireValue(
          prev.people === data.people &&
            prev.fee === data.fee &&
            prev.budget === data.budget &&
            prev.roleId === data.roleId,
          '已有执行人，不能修改角色、人数或金额',
        )
        requireValue(
          prev.points.slice(0, prev.done).every((point, i) => isDeepStrictEqual(point, data.points[i])),
          '已完成的检查点不可修改',
        )
      }
      const id = prev?.id || key()
      const task: Task = prev ?? {
        ...data,
        id,
        code: numberFor('TSK', w.tasks.length),
        creator: admin,
        archived: false,
        state: '草稿',
        applicants: [],
        assigned: [],
        done: 0,
        logs: [],
        punches: [],
        risk: '低',
        created: at,
      }
      const publishing = task.state === '草稿' && !c.draft
      Object.assign(task, data)
      if (!prev) w.tasks.unshift(task)
      if (publishing) task.state = '招募中'
      if (!c.draft) {
        task.risk = data.due < day() ? '高' : data.due <= day(1) ? '中' : '低'
        const msg = publishing ? '任务已发布，开始招募。' : '任务信息已更新。'
        log(task, msg)
        notice(task.name, msg, '/tasks/' + id, '待')
      }
      return id
    }
    case 'task.assign': {
      const t = byId(w.tasks, c.id)
      const worker = byId(w.workers, c.workerId)
      requireValue(!t.archived && t.state === '招募中', '任务当前不可指派')
      requireValue(!t.assigned.includes(worker.id), '已选择该执行人')
      t.assigned.push(worker.id)
      t.applicants = t.applicants.filter((a) => a !== worker.id)
      if (t.assigned.length >= t.people) {
        t.state = '进行中'
        t.applicants = []
        const proj = w.projects.find((p) => p.id === t.projectId)
        if (proj?.status === '规划中') proj.status = '进行中'
      }
      log(t, '确认执行人 ' + worker.name)
      notice(t.name, '已指派 ' + worker.name + ' · ' + t.state, '/tasks/' + t.id, '审')
      return t.id
    }
    case 'task.action': {
      const t = byId(w.tasks, c.id)
      requireValue(!t.archived && t.state !== '草稿', '任务当前不可操作')
      const active = t.state === '进行中'
      const dispute = w.disputes.some((d) => d.taskId === t.id && !d.result)
      checkFiles(c.files ?? [])
      let info = ''
      if (c.action === 'point') {
        requireValue(active && t.done < t.points.length, '当前没有需要确认的检查点')
        info = '已确认检查点「' + t.points[t.done].name + '」'
        t.done++
      } else if (c.action === 'submit') {
        requireValue(active && t.done === t.points.length, '请先确认全部检查点')
        requireValue(c.text || c.files?.length, '请填写交付说明或提供附件')
        t.state = '验收中'
        info = '已提交成果验收'
      } else if (c.action === 'approve') {
        requireValue(t.state === '验收中' && !dispute, '请检查任务状态及未处理的争议')
        t.state = '待付款'
        info = '验收通过，等待结算'
      } else if (c.action === 'return') {
        requireValue(t.state === '验收中' && c.text, '请填写退回原因')
        t.state = '进行中'
        t.done = Math.max(0, t.done - 1)
        info = '已退回修改'
      } else if (c.action === 'pay') {
        requireValue(t.state === '待付款' && !dispute, '请检查结算状态及未处理的争议')
        requireValue(!w.payments.some((p) => p.taskId === t.id), '任务已经结算过了')
        const amount = settlement(t)
        requireValue(
          t.assigned.length === t.people && amount > 0 && amount <= t.budget,
          '请核对执行人数和结算金额',
        )
        requireValue(w.balance >= amount, '模拟可用余额不足')
        const person = t.assigned.map((id) => byId(w.workers, id).name).join('、')
        w.payments.unshift({ id: key(), name: t.name, at, person, taskId: t.id, amount })
        w.balance = (Math.round(w.balance * 100) - Math.round(amount * 100)) / 100
        t.state = '已完成'
        t.assigned.forEach((id) => {
          const person = byId(w.workers, id)
          person.completion = Math.round((person.completion * person.count + 100) / (person.count + 1))
          person.count++
        })
        info = '已完成模拟结算 ' + money(amount, 2)
      } else if (c.action === 'log') {
        requireValue(c.text || c.files?.length, '请填写日志内容或添加附件')
        log(t, c.text || '补充附件', c.files)
        return t.id
      } else {
        requireValue(active, '仅进行中任务可以打卡')
        t.punches.unshift({ at, actor: admin, actorId: actor?.id, text: admin + ' · ' + (c.text || '工作打卡') })
        return t.id
      }
      log(t, info + (c.text ? ' · ' + c.text : ''), c.files)
      notice(t.name, info, '/tasks/' + t.id, c.action === 'pay' ? '付' : '审')
      return t.id
    }
    case 'role.save': {
      checkSkills(c.data.skills)
      if (c.data.image) requireValue(hasFile(c.data.image), '请上传 2 MB 以内的 PNG、JPG 或 WebP 头像')
      requireValue(!w.roles.some((r) => r.name === c.data.name && r.id !== c.id), '已有同名角色')
      if (c.id) {
        const old = byId(w.roles, c.id)
        for (const person of w.workers) if (person.role === old.name) person.role = c.data.name
        Object.assign(old, c.data)
        return c.id
      }
      const id = key()
      w.roles.unshift({ ...c.data, id, own: true })
      return id
    }
    case 'role.remove': {
      const role = byId(w.roles, c.id)
      requireValue(!w.tasks.some((t) => t.roleId === c.id), '有任务使用了此角色，不能删除')
      requireValue(!w.workers.some((person) => person.role === role.name), '零工库仍在使用此角色，不能删除')
      w.roles = w.roles.filter((r) => r.id !== c.id)
      return c.id
    }
    case 'template.save': {
      const error = checkPoints(c.data.points)
      requireValue(!error, error)
      requireValue(
        !w.templates.some((t) => t.own && t.name === c.data.name && t.id !== c.id),
        '我的模板中已有同名模板',
      )
      if (c.id) {
        const item = byId(w.templates, c.id)
        requireValue(item.own, '请先复制到我的模板再编辑')
        Object.assign(item, c.data)
        return item.id
      }
      const id = key()
      w.templates.unshift({ ...c.data, id, own: true })
      return id
    }
    case 'worker.profile': {
      const worker = byId(w.workers, actor?.id || '')
      checkFiles(c.data.samples ?? [])
      requireValue(
        w.roles.some((r) => r.name === c.data.role),
        '请选择已有任务角色',
      )
      Object.assign(worker, c.data)
      return worker.id
    }
    case 'worker.join': {
      requireValue(c.code === inviteCode, '邀请码不正确')
      checkFiles(c.data.samples ?? [])
      requireValue(
        w.roles.some((r) => r.name === c.data.role),
        '请选择已有任务角色',
      )
      requireValue(
        !w.workers.some((v) => v.name === c.data.name && v.city === c.data.city && v.role === c.data.role),
        '该零工已在库中，请选择在库零工报名',
      )
      const id = key()
      if (c.taskId) applyForTask(c.taskId, id, c.data.name)
      w.workers.unshift({
        ...c.data,
        id,
        level: '普通会员',
        joinedOn: day(),
        invited: true,
        count: 0,
        rating: 0,
        completion: 0,
        avatar: w.workers.length % 8,
        works: [],
      })
      if (!c.taskId) notice(c.data.name + ' 已加入零工库', c.data.city + ' · ' + c.data.role, '/workers')
      return id
    }
    case 'task.apply': {
      requireValue(c.code === inviteCode, '邀请码不正确')
      const worker = byId(w.workers, c.workerId)
      applyForTask(c.taskId, worker.id, worker.name)
      return worker.id
    }
    case 'notice.read':
      w.notices.forEach((n) => {
        if (!c.id || n.id === c.id) n.read = true
      })
      return ''
    case 'dashboard':
      w.dashboard = c.value
      return ''
    case 'chat': {
      requireValue(
        w.settings.filter((r) => r.id === 's0' || r.id === 's1').every((r) => r.enabled),
        '请在智能体管理和模型配置中启用本地助手',
      )
      const thread = c.id ? byId(w.chats, c.id) : { name: c.text.slice(0, 26), id: key(), messages: [] }
      thread.messages.push(reply(w, c.text))
      w.chats = [thread, ...w.chats.filter((v) => v.id !== thread.id)]
      return thread.id
    }
    case 'term': {
      const rows = w[c.entity]
      if (c.remove) {
        requireValue(rows.includes(c.name), '未找到该条目')
        const linked =
          c.entity === 'skills'
            ? [...w.tasks, ...w.roles].some((t) => t.skills.includes(c.name))
            : [...w.projects, ...w.tasks, ...w.members].some((t) => t.group === c.name)
        requireValue(!linked, '此项正在使用中，无法删除')
        w[c.entity] = rows.filter((n) => n !== c.name)
      } else {
        requireValue(!rows.includes(c.name), '名称已存在')
        rows.unshift(c.name)
      }
      return ''
    }
    case 'member.save': {
      requireValue(w.groups.includes(c.group), '请选择已有用户组')
      requireValue(!w.members.some((m) => m.id !== c.id && m.name === c.name), '已存在同名成员')
      if (c.id) {
        const prev = byId(w.members, c.id)
        requireValue(
          prev.id !== 'user0' || (prev.name === c.name && prev.role === c.role),
          '初始管理员名称和角色不可修改',
        )
        w.projects.forEach((p) => {
          if (p.owner === prev.name) p.owner = c.name
        })
        Object.assign(prev, { name: c.name, role: c.role, group: c.group })
        return prev.id
      }
      const id = key()
      w.members.push({ id, name: c.name, role: c.role, group: c.group })
      return id
    }
    case 'setting.save': {
      const data = { type: c.kind, name: c.name, desc: c.desc, enabled: c.enabled }
      if (c.id) {
        const current = byId(w.settings, c.id)
        requireValue(current.type === c.kind, '配置类型不一致')
        requireValue(c.id !== 's2', '当前工作区接口不可更改')
        Object.assign(current, data)
        return c.id
      }
      const id = key()
      w.settings.push({ ...data, id })
      return id
    }
    case 'fund.credit': {
      const fen = Math.round(c.amount * 100)
      requireValue(fen > 0, '模拟充值金额应至少为 0.01 元')
      const next = Math.round(w.balance * 100) + fen
      requireValue(next <= 99999999999, '模拟余额不能超过 999,999,999.99 元')
      const id = key()
      w.balance = next / 100
      w.credits ??= []
      w.credits.unshift({ id, at, person: admin, amount: fen / 100 })
      return id
    }
    case 'invoice.save': {
      byId(w.payments, c.txId)
      requireValue(!w.invoices.some((i) => i.txId === c.txId && i.id !== c.id), '该笔记录已经登记')
      const state = c.register ? '已登记' : '草稿'
      if (c.id) {
        const i = byId(w.invoices, c.id)
        requireValue(i.state === '草稿', '已经登记的记录不能修改')
        Object.assign(i, { state, title: c.title, txId: c.txId, at })
        return i.id
      }
      const id = key()
      w.invoices.unshift({ id, txId: c.txId, title: c.title, state, at })
      return id
    }
    case 'dispute.create': {
      const task = byId(w.tasks, c.taskId)
      requireValue(!task.archived && task.state !== '草稿', '请选择已发布的任务')
      requireValue(!w.disputes.some((d) => d.taskId === task.id && !d.result), '该任务已有待处理的争议')
      const id = key()
      w.disputes.unshift({ id, at, taskId: task.id, reason: c.reason, result: '' })
      log(task, '发起争议 · ' + c.reason)
      notice(task.name, '有待处理的争议', '/disputes', '待')
      return id
    }
    case 'dispute.resolve': {
      const d = byId(w.disputes, c.id)
      requireValue(!d.result, '争议已处理')
      d.result = c.result
      const t = byId(w.tasks, d.taskId)
      log(t, '争议处理完毕 · ' + c.result)
      notice(t.name, '争议已处理', '/disputes', '审')
      return c.id
    }
  }
}

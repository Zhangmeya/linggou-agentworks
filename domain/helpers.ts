import type { Task, TaskInput, Project, Point, Workspace } from './model.ts'

export function day(offset = 0) {
  const now = new Date()
  now.setDate(now.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}
export function calendarWeek() {
  const weekday = (new Date().getDay() + 6) % 7
  return Array.from({ length: 7 }, (_, i) => day(i - weekday))
}
export const money = (value: number, decimals = 0) =>
  '¥' + value.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })
export const total = (values: number[]) => values.reduce((sum, n) => sum + Math.round(n * 100), 0) / 100
export const when = (s: string) => (s ? s.replaceAll('-', '/') : '—')
export const stamp = (s: string) =>
  new Date(s).toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
export const activeTasks = (w: Workspace) => w.tasks.filter((t) => !t.archived && t.state !== '草稿')
export const assistantEnabled = (w: Workspace) =>
  ['s0', 's1'].every((id) => w.settings.some((s) => s.id === id && s.enabled))
export const paid = (w: Workspace) => total(w.payments.map((p) => p.amount))
// Amounts are denominated in yuan. Convert to fen before multiplying, splitting or summing.
export const settlement = (task: Pick<TaskInput, 'fee' | 'people'>) =>
  (Math.round(task.fee * 100) * task.people) / 100
export const splitBudget = (budget: number, people: number) => Math.floor(Math.round(budget * 100) / people) / 100
export const pendingPayments = (w: Workspace) => w.tasks.filter((t) => t.state === '待付款')
export const waiting = (w: Workspace) => total(pendingPayments(w).map(settlement))
export function projectAmounts(w: Workspace, projectId: string) {
  // Archiving a record changes what the operating lists show. It never removes a commitment or payment.
  const tasks = w.tasks.filter(
    (t) => t.projectId === projectId && t.state !== '草稿' && (!t.archived || t.state !== '招募中'),
  )
  const ids = new Set(tasks.map((t) => t.id))
  const paid = total(w.payments.filter((p) => ids.has(p.taskId)).map((p) => p.amount))
  const forecast = total(tasks.filter((t) => t.state !== '已完成').map(settlement))
  return {
    budget: total(tasks.map((t) => t.budget)),
    expected: total([paid, forecast]),
    paid,
    includesArchive: tasks.some((t) => t.archived),
  }
}
export function riskFor(t: Task) {
  if (['已完成', '待付款', '验收中', '草稿'].includes(t.state)) return '低'
  if (t.due && t.due < day()) return '高'
  return t.due && t.due <= day(1) && t.risk === '低' ? '中' : t.risk
}
export function metrics(w: Workspace) {
  const tasks = activeTasks(w)
  return {
    review: tasks.filter((t) => t.state === '招募中').reduce((s, t) => s + t.applicants.length, 0),
    working: tasks.filter((t) => t.state === '进行中').length,
    inspect: tasks.filter((t) => t.state === '验收中').length,
    available: w.workers.length,
    escrow: total(w.tasks.filter((t) => ['进行中', '验收中', '待付款'].includes(t.state)).map(settlement)),
  }
}
export function taskProgress(t: Task) {
  if (t.state === '草稿') return 0
  if (t.state === '招募中') return 20
  if (t.state === '进行中') return 40 + Math.round((t.done / (t.points.length || 1)) * 20)
  if (t.state === '验收中') return 60
  if (t.state === '待付款') return 80
  return 100
}
export function projectProgress(p: Project, tasks: Task[]) {
  if (p.status === '已完成') return 100
  const children = tasks.filter((t) => !t.archived && t.state !== '草稿' && t.projectId === p.id)
  const items = [...p.milestones.map((m) => (m.done ? 100 : 0)), ...children.map(taskProgress)]
  return items.length ? Math.round(items.reduce((a, b) => a + b, 0) / items.length) : 0
}
export const projectRisks = (p: Project, w: Workspace) =>
  activeTasks(w).filter((t) => t.projectId === p.id && riskFor(t) !== '低').length
export const newPoint = (): Point => ({
  name: '',
  type: '进度确认',
  percent: 50,
  date: '',
  deliverable: '',
  format: '',
  description: '',
})
export function emptyTask(): TaskInput {
  return {
    name: '',
    mode: '',
    budget: 0,
    priority: '中',
    projectId: '',
    milestoneId: '',
    group: '',
    desc: '',
    start: '',
    due: '',
    location: '',
    city: '',
    files: [],
    roleId: '',
    people: 1,
    fee: 0,
    duration: 5,
    skills: [],
    requirements: '',
    templateId: '',
    points: [],
  }
}
export function checkPoints(points: Point[]) {
  if (!points.length) return '请至少添加一个检查点'
  let previousDate = ''
  for (const [i, p] of points.entries()) {
    if (!p.name.trim()) return '请填写第 ' + (i + 1) + ' 个检查点的名称'
    if (i && p.percent < points[i - 1].percent) return '检查进度应按顺序递增'
    if (p.date && p.date < previousDate) return '请检查各检查点的日期顺序'
    if (p.date) previousDate = p.date
  }
  return ''
}
export function validateTask(input: TaskInput, step: number) {
  if (step === 0) {
    if (!input.name.trim()) return '请填写任务名称'
    if (!input.mode) return '请选择任务模式'
    if (input.budget <= 0) return '预算应大于 0 元'
    if (!validMoney(input.budget)) return '预算最多保留两位小数，且不能超过 999,999,999 元'
    if (!input.desc.trim()) return '请填写任务描述'
    if (!input.start || !input.due) return '请选择开始和截止时间'
    if (input.due < input.start) return '截止时间不能早于开始时间'
    if (!input.location) return '请选择工作地点'
    if (input.location !== '居家办公' && !input.city.trim()) return '请填写工作城市'
  } else if (step === 1) {
    if (!input.roleId) return '请选择任务角色'
    if (input.people < 1 || input.people > 100 || !Number.isInteger(input.people))
      return '需要人数应为 1 至 100 人'
    if (input.fee <= 0) return '单人预算应大于 0 元'
    if (!validMoney(input.fee)) return '单人预算最多保留两位小数，且不能超过 999,999,999 元'
    if (!Number.isInteger(input.duration) || input.duration < 1 || input.duration > 365)
      return '交付周期应为 1 至 365 天'
    if (settlement(input) > input.budget) return '角色总预算超过了任务预算上限'
  } else {
    const invalid = checkPoints(input.points)
    if (invalid) return invalid
    if (input.points.some((p) => p.date && (p.date < input.start || p.date > input.due)))
      return '检查点计划日期应在任务周期内'
  }
  return ''
}
function validMoney(amount: number) {
  return (
    Number.isFinite(amount) && amount <= 999999999 && Math.abs(amount * 100 - Math.round(amount * 100)) < 0.0001
  )
}
export function useTemplate(points: Point[], start: string, due: string) {
  const from = Date.parse(start),
    to = Date.parse(due)
  return points.map((p) => ({
    ...p,
    date: isFinite(from + to)
      ? new Date(from + Math.round(((to - from) * p.percent) / 8640000000) * 86400000).toISOString().slice(0, 10)
      : '',
  }))
}

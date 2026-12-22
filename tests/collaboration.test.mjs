import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../domain/service.ts'
import { commandSchema, inviteCode, admin } from '../domain/model.ts'
import { seed } from '../domain/seed.ts'
import {
  checkPoints,
  day,
  emptyTask,
  metrics,
  projectAmounts,
  projectProgress,
  riskFor,
  settlement,
  splitBudget,
  useTemplate,
  waiting,
} from '../domain/helpers.ts'
import { reply } from '../domain/assistant.ts'

function demo() {
  const w = seed()
  const run = (command) => apply(w, commandSchema.parse(command))
  const data = {
    ...emptyTask(),
    name: '海报方案',
    location: '居家办公',
    mode: '固定总价',
    budget: 2800,
    roleId: 'r1',
    fee: 1299.99,
    people: 2,
    start: day(),
    due: day(10),
    desc: '制作节日海报',
    templateId: 'tpl0',
    points: useTemplate(w.templates[0].points, day(), day(10)),
  }
  const publish = () => run({ type: 'task.save', draft: false, data })
  return { w, run, data, publish }
}
test('新零工和在库零工报名，企业审核，满员后停止招募', () => {
  const { w, run, publish } = demo()
  const taskId = publish()
  const task = w.tasks[0]
  const original = metrics(w)
  const data = { name: '零工示例', role: '设计师', city: '成都', bio: '擅长视觉设计' }
  const join = { type: 'worker.join', data, taskId, code: inviteCode }
  const applyExisting = { type: 'task.apply', code: inviteCode, taskId, workerId: 'w3' }
  assert.throws(() => run({ ...join, code: 'wrong' }), /邀请码/)
  assert.throws(() => run({ ...join, data: { ...data, role: '无效' } }), /角色/)
  const workerId = run(join)
  assert.equal(w.workers.length, 36)
  assert.equal(w.notices[0].url, '/tasks/' + taskId)
  assert.throws(() => run(join), /已在库/)
  run(applyExisting)
  assert.equal(metrics(w).review, original.review + 2)
  assert.deepEqual(task.applicants, [workerId, 'w3'])
  assert.throws(() => run(applyExisting), /已提交报名/)
  run({ type: 'task.assign', id: taskId, workerId: 'w3' })
  assert.equal(metrics(w).review, original.review + 1)
  assert.throws(() => run(applyExisting), /已是/)
  run({ type: 'task.assign', id: taskId, workerId })
  assert.equal(metrics(w).review, original.review)
  assert.equal(metrics(w).working, original.working + 1)
  assert.equal(task.state, '进行中')
  assert.throws(() => run({ ...join, data: { ...data, name: '后来的零工' } }), /停止招募/)
  assert.throws(() => run({ ...applyExisting, workerId: 'w2' }), /停止招募/)
  assert.equal(w.workers.length, 36)
  assert.equal(
    w.workers.some((v) => v.name === '后来的零工'),
    false,
  )
})
test('单人金额按分计算，归档后保留待结算款，争议阻止结算，登记发票去重', () => {
  const { w, run, publish, data } = demo()
  const projectId = run({
    type: 'project.save',
    data: {
      name: '设计交付',
      owner: admin,
      province: '浙江省',
      city: '杭州市',
      desc: '',
      group: '',
      due: '',
      status: '规划中',
      priority: '中',
    },
  })
  data.projectId = projectId
  const id = publish()
  const t = w.tasks[0]
  assert.deepEqual(projectAmounts(w, projectId), {
    budget: 2800,
    expected: 2599.98,
    paid: 0,
    includesArchive: false,
  })
  const before = w.balance
  assert.equal(splitBudget(1.15, 1), 1.15)
  assert.equal(splitBudget(100, 3), 33.33)
  assert.equal(settlement(t), 2599.98)
  const act = (action, text = '') => run({ type: 'task.action', id, action, text })
  for (const workerId of ['w3', 'w4']) run({ type: 'task.assign', id, workerId })
  assert.equal(metrics(w).escrow, 60599.98)
  t.points.forEach(() => act('point'))
  act('submit', '源文件已交付')
  act('approve')
  assert.equal(waiting(w), 10099.98)
  run({ type: 'archive', entity: 'task', id, archived: true })
  assert.equal(waiting(w), 10099.98)
  assert.equal(metrics(w).escrow, 60599.98)
  assert.throws(() => act('pay'), /不可操作/)
  run({ type: 'archive', entity: 'task', id, archived: false })
  const dispute = run({ type: 'dispute.create', taskId: id, reason: '验收有疑问' })
  assert.throws(() => act('pay'), /争议/)
  assert.throws(() => run({ type: 'archive', entity: 'task', id, archived: true }), /争议/)
  run({ type: 'dispute.resolve', id: dispute, result: '文件已核对' })
  act('pay')
  assert.equal(w.balance, before - 2599.98)
  assert.equal(waiting(w), 7500)
  assert.equal(metrics(w).escrow, 58000)
  assert.equal(w.payments[0].amount, 2599.98)
  assert.deepEqual(projectAmounts(w, projectId), {
    budget: 2800,
    expected: 2599.98,
    paid: 2599.98,
    includesArchive: false,
  })
  run({ type: 'archive', entity: 'task', id, archived: true })
  assert.deepEqual(projectAmounts(w, projectId), {
    budget: 2800,
    expected: 2599.98,
    paid: 2599.98,
    includesArchive: true,
  })
  assert.equal(w.payments[0].person, '陈晓红、张强')
  assert.equal(t.logs[0].text, '已完成模拟结算 ¥2,599.98')
  const invoice = { type: 'invoice.save', txId: w.payments[0].id, register: false, title: '示例公司' }
  const invoiceId = run(invoice)
  assert.throws(() => run(invoice), /已经登记/)
  run({ ...invoice, id: invoiceId, register: true })
  assert.equal(w.invoices[0].state, '已登记')
  assert.throws(() => run({ ...invoice, id: invoiceId }), /不能修改/)
})
test('项目关联、里程碑归属和结项检查', () => {
  const { w, run, data, publish } = demo()
  const project = {
    name: '视觉协作',
    owner: admin,
    province: '四川省',
    city: '成都市',
    group: w.groups[0],
    due: day(15),
    desc: '说明',
    priority: '中',
    status: '规划中',
  }
  const id = run({ type: 'project.save', data: project })
  const p = w.projects[0]
  const mark = run({ type: 'milestone.save', projectId: id, data: { name: '阶段确认', date: day(4), desc: '' } })
  const close = () => run({ type: 'project.save', id, data: { ...project, status: '已完成' } })
  assert.throws(close, /里程碑/)
  run({ type: 'milestone.toggle', projectId: id, id: mark })
  assert.equal(projectProgress(p, w.tasks), 100)
  data.projectId = id
  data.milestoneId = 'm1-0'
  assert.throws(publish, /记录不存在/)
  data.milestoneId = mark
  data.people = 1
  const task = publish()
  assert.equal(projectProgress(p, w.tasks), 60)
  assert.throws(close, /完成该项目下的任务/)
  run({ type: 'task.assign', id: task, workerId: 'w3' })
  assert.equal(p.status, '进行中')
  assert.equal(projectProgress(p, w.tasks), 70)
  assert.throws(() => run({ type: 'task.save', id: task, draft: false, data: { ...data, fee: 1 } }), /不能修改/)
  run({ type: 'task.action', id: task, action: 'point', text: '' })
  assert.throws(
    () => run({ type: 'task.save', id: task, draft: false, data: { ...data, points: data.points.slice(1) } }),
    /已完成的检查点/,
  )
})
test('执行中可以更新说明，已完成检查点的内容按字段保护', () => {
  const { w, run } = demo()
  const task = w.tasks.find((t) => t.state === '进行中' && t.done > 0)
  const input = { type: 'task.save', id: task.id, draft: false, data: { ...task, desc: '修订补充说明' } }
  run(input)
  assert.equal(task.desc, '修订补充说明')
  const changed = structuredClone(input)
  changed.data.points[0].name = '更改已确认内容'
  assert.throws(() => run(changed), /已完成的检查点/)
})
test('角色、技能和模板的引用保护，已发布的检查点保持独立', () => {
  const { w, run, data, publish } = demo()
  const role = { name: '插画师', desc: '插画及配色', avatar: 2, skills: ['Illustrator'], category: '设计' }
  const id = run({ type: 'role.save', data: role })
  assert.throws(() => run({ type: 'role.save', data: role }), /同名/)
  run({ type: 'worker.join', code: inviteCode, data: { name: '示例', city: '上海', role: role.name, bio: '' } })
  run({ type: 'role.save', id, data: { ...role, name: '场景插画师' } })
  assert.equal(w.workers[0].role, '场景插画师')
  assert.throws(() => run({ type: 'role.remove', id }), /零工库/)
  assert.throws(() => run({ type: 'term', name: 'Illustrator', entity: 'skills', remove: true }), /使用中/)
  const base = w.templates[1]
  assert.throws(() => run({ type: 'template.save', id: base.id, data: base }), /复制/)
  const copy = run({ type: 'template.save', data: { ...base, name: '节日海报验收' } })
  const points = w.templates[0].points
  assert.equal(
    checkPoints(points.map((p, i) => ({ ...p, date: [day(5), '', day(3)][i] }))),
    '请检查各检查点的日期顺序',
  )
  data.templateId = copy
  data.roleId = id
  data.points = useTemplate(points, data.start, data.due)
  publish()
  run({ type: 'template.save', id: copy, data: { ...w.templates[0], points: points.slice(1) } })
  assert.equal(w.tasks[0].points.length, 3)
  assert.equal(w.templates[0].points.length, 2)
  assert.throws(() => run({ type: 'role.remove', id }), /任务使用/)
})
test('成员和项目负责人同步，工作台视图、通知状态与对话启停', () => {
  const { w, run } = demo()
  const member = w.members[1]
  const id = member.id
  const project = w.projects.find((p) => p.owner === member.name)
  run({ type: 'member.save', ...member, id, name: '负责人示例' })
  assert.equal(project.owner, '负责人示例')
  assert.throws(() => run({ type: 'term', name: member.group, entity: 'groups', remove: true }), /使用中/)
  run({ type: 'dashboard', value: 'trend' })
  assert.equal(w.dashboard, 'trend')
  run({ type: 'notice.read' })
  assert.ok(w.notices.every((n) => n.read))
  const q = '有哪些任务待付款？'
  assert.match(reply(w, q).answer, /2 个任务待付款/)
  const thread = run({ type: 'chat', text: q })
  run({ type: 'chat', id: thread, text: '校园告警联动测试' })
  assert.equal(w.chats[0].messages.length, 2)
  assert.equal(w.chats[0].messages[1].links[0].url, '/tasks/t4')
  const first = w.settings[0]
  run({ type: 'setting.save', kind: 'agent', id: first.id, enabled: false, name: first.name, desc: first.desc })
  assert.throws(() => run({ type: 'chat', text: q }), /启用本地助手/)
})
test('风险随截止日更新，本机查询排除已交付记录并区分姓名前缀', () => {
  const { w } = demo()
  const t = w.tasks.find((t) => t.state === '进行中')
  t.due = day(1)
  assert.equal(riskFor(t), '中')
  t.due = day(-1)
  assert.equal(riskFor(t), '高')
  assert.match(reply(w, '有多少逾期任务').answer, /2 个进行中的任务已逾期/)
  t.state = '待付款'
  assert.equal(riskFor(t), '低')
  assert.match(reply(w, '逾期任务').answer, /1 个进行中的任务已逾期/)
  const person = reply(w, '查找陈晓红')
  assert.match(person.answer, /陈晓红 · 设计师/)
  assert.equal(new URL(person.links[0].url, 'http://localhost').searchParams.get('name'), '陈晓红')
  assert.match(reply(w, '已完成任务有哪些').answer, /已完成的任务共 5 个/)
})

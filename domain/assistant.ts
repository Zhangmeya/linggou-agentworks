import type { Workspace, Conversation, Project, Task } from './model.ts'
import {
  metrics,
  activeTasks,
  projectAmounts,
  projectRisks,
  projectProgress,
  riskFor,
  day,
  money,
  taskProgress,
  waiting,
  pendingPayments,
  settlement,
} from './helpers.ts'

export function analyzeTask(w: Workspace, t: Task) {
  const role = w.roles.find((r) => r.id === t.roleId)?.name || '未配置角色'
  const p = t.points[t.done]
  const late = t.due && t.due < day() && ['招募中', '进行中'].includes(t.state)
  const advice = {
    草稿: '继续配置基本信息、任务角色和检查点后发布。',
    招募中: t.applicants.length
      ? '有 ' + t.applicants.length + ' 份报名待审核。建议先核对作品、评分和可投入时间。'
      : '暂无报名，建议从零工库选择有相关经验的执行人。',
    进行中: p
      ? '下一步确认「' +
        p.name +
        '」' +
        (p.date ? '，计划日期 ' + p.date : '') +
        '。' +
        (p.deliverable ? '需检查 ' + p.deliverable + '。' : '')
      : '检查点已全部完成，可提交最终成果验收。',
    验收中: '核对交付文件及完成标准，确认是否需要退回修改。',
    待付款: '已完成验收，可按验收记录核对收款人和模拟结算金额。',
    已完成: '任务已完成，工作日志中可查看交付记录。',
  }[t.state]
  return (
    '「' +
    t.name +
    '」' +
    t.state +
    '，进度 ' +
    taskProgress(t) +
    '%。\n' +
    role +
    ' · ' +
    t.people +
    ' 人 · 预算上限 ' +
    money(t.budget) +
    ' · ' +
    (t.state === '已完成' ? '已结算 ' : '预计结算 ') +
    money(settlement(t)) +
    '\n' +
    (late ? '已超过截止日期，建议优先跟进。\n' : '') +
    advice
  )
}
export function analyzeProject(w: Workspace, p: Project) {
  const items = activeTasks(w).filter((t) => t.projectId === p.id)
  const next = p.milestones.filter((m) => !m.done).sort((a, b) => a.date.localeCompare(b.date))[0]
  const risks = projectRisks(p, w)
  const costs = projectAmounts(w, p.id)
  return (
    '「' +
    p.name +
    '」' +
    p.status +
    '，综合进度 ' +
    projectProgress(p, items) +
    '%。\n关联 ' +
    items.length +
    ' 个任务，' +
    risks +
    ' 个存在中高风险。' +
    (risks ? '建议优先跟进「' + items.find((t) => riskFor(t) !== '低')?.name + '」。' : '') +
    '\n预计总成本 ' +
    money(costs.expected, 2) +
    '，已结算 ' +
    money(costs.paid, 2) +
    '。' +
    (next
      ? '\n下一里程碑是 ' + next.date + ' 的「' + next.name + '」。'
      : p.milestones.length
        ? '\n里程碑均已完成。'
        : '\n可先添加交付里程碑。')
  )
}
export function reply(w: Workspace, question: string): Conversation['messages'][number] {
  const links: { url: string; label: string }[] = []
  function link(url: string, label: string) {
    links.push({ url, label })
  }
  const q = question.toLowerCase().replace(/\s/g, '')
  const tasks = activeTasks(w),
    m = metrics(w)
  const mentions = (name: string) => name.trim().length > 0 && q.includes(name.toLowerCase().replace(/\s/g, ''))
  const task = tasks
    .filter((t) => mentions(t.name) || mentions(t.code))
    .sort((a, b) => b.name.length - a.name.length)[0]
  const project = w.projects
    .filter((p) => !p.archived && (mentions(p.name) || mentions(p.code)))
    .sort((a, b) => b.name.length - a.name.length)[0]
  const role = w.roles.filter((r) => mentions(r.name)).sort((a, b) => b.name.length - a.name.length)[0]?.name
  const person = w.workers.filter((p) => mentions(p.name)).sort((a, b) => b.name.length - a.name.length)[0]?.name
  let answer = ''
  if (task) {
    answer = analyzeTask(w, task)
    link('/tasks/' + task.id, '打开任务详情')
  } else if (project) {
    answer = analyzeProject(w, project)
    link('/projects/' + project.id, '打开项目详情')
  } else if (/发[布起].*任务|新建任务|创建任务/.test(q)) {
    answer = '发布任务需要名称、预算、时间和交付要求。选好角色后，可直接套用检查点模板。'
    link('/publish', '发布任务')
    link('/templates', '查看检查点模板')
  } else if (/新[增建].*项目|创建.*项目/.test(q)) {
    answer = '创建项目后，可以配置里程碑，并把需要协作的任务关联到项目。'
    link('/projects?new=1', '创建项目')
  } else if (/风险|逾期|延期/.test(q)) {
    const late = /逾期|延期/.test(q)
    const risky = tasks.filter((t) => (late ? t.state === '进行中' && t.due < day() : riskFor(t) !== '低'))
    answer =
      '有 ' +
      risky.length +
      (late ? ' 个进行中的任务已逾期。' : ' 个未完成的任务存在中高风险。') +
      risky
        .slice(0, 4)
        .map((t) => '\n' + t.name + ' · ' + (t.due < day() ? '已逾期' : riskFor(t) + '风险') + ' · ' + t.due)
        .join('')
    risky.slice(0, 4).forEach((t) => link('/tasks/' + t.id, t.name))
  } else if (person || role || /零工|设计|技术|找人|剪辑|开发|文案|邀请|人员|找.*(测试|产品|实施)/.test(q)) {
    const city = w.workers.filter((p) => mentions(p.city)).sort((a, b) => b.city.length - a.city.length)[0]?.city
    const skill = role ?? q.match(/设计|开发|剪辑|文案|测试|产品|实施/)?.[0]
    const match = w.workers.filter(
      (p) => (!person || p.name === person) && (!city || p.city === city) && (!skill || p.role.includes(skill)),
    )
    const result = match
      .slice()
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 4)
    answer =
      (city || skill || person
        ? '按城市、姓名和角色匹配到 ' + match.length + ' 人。'
        : '库中共有 ' + m.available + ' 名零工，以下人员评分较高。') +
      result
        .map(
          (p) =>
            '\n' + p.name + ' · ' + p.role + ' · ' + p.city + ' · ' + (p.rating ? p.rating + ' 分' : '暂无评分'),
        )
        .join('')
    const filters = new URLSearchParams()
    if (city) filters.set('city', city)
    if (person) filters.set('name', person)
    if (role && w.workers.some((p) => p.role === role)) filters.set('role', role)
    link('/workers' + (filters.size ? '?' + filters : ''), '进入零工库')
  } else if (/余额|资金|结算|付款|财务/.test(q)) {
    const pending = pendingPayments(w)
    answer =
      '当前有 ' +
      pending.length +
      ' 个任务待付款，待结算 ' +
      money(waiting(w), 2) +
      '，可用余额 ' +
      money(w.balance, 2) +
      '。以上为本机演示账目。' +
      pending
        .slice(0, 4)
        .map((t) => '\n' + t.name + (t.archived ? '（已归档）' : ''))
        .join('')
    link('/finance', '查看资金流水')
    link('/tasks?tab=待付款', '待付款任务')
  } else if (/验收|报名|审核|招募|进度|任务|待办|工作台|今天/.test(q)) {
    answer =
      '目前有 ' + m.review + ' 份报名待审核，' + m.working + ' 个任务进行中，' + m.inspect + ' 个任务待验收。'
    const applicants = /报名|审核/.test(q)
    const state = /已完成|已交付|已结清/.test(q)
      ? '已完成'
      : /验收/.test(q)
        ? '验收中'
        : applicants || /招募/.test(q)
          ? '招募中'
          : '进行中'
    const results = tasks.filter(
      (t) => t.state === state && (!applicants || state !== '招募中' || t.applicants.length),
    )
    if (state === '已完成' || state === '招募中')
      answer += '\n' + (applicants ? '有报名待审核' : state) + '的任务共 ' + results.length + ' 个。'
    if (results.length)
      answer +=
        '\n' +
        results
          .slice(0, 3)
          .map((t) => t.name)
          .join('、') +
        (results.length > 3 ? '等。' : '。')
    link('/tasks?tab=' + state + (applicants && state === '招募中' ? '&review=1' : ''), '查看' + state + '任务')
    link('/tasks', '全部任务')
  } else if (/项目|里程碑/.test(q)) {
    const open = w.projects.filter((p) => !p.archived && p.status !== '已完成')
    answer =
      '当前有 ' +
      open.length +
      ' 个未完成项目。' +
      open
        .slice(0, 4)
        .map((p) => '\n' + p.name + ' · ' + p.status + ' · ' + p.owner)
        .join('')
    link('/projects', '进入项目管理')
  } else {
    answer =
      '我可以查询这个工作区里的任务、项目、零工和资金。试试“哪些任务有风险”“找北京的文案策划”，或输入完整任务名称。'
    link('/tasks', '查看任务')
    link('/projects', '查看项目')
    link('/workers', '查找零工')
  }
  return { question, answer, links }
}

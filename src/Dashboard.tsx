import { useId, useMemo, useState } from 'react'
import { ChevronRight, ClipboardMinus, Clock3, Flag, Stamp, UsersRound, Plus } from 'lucide-react'
import type { Task, Notice } from '../domain/model.ts'
import { activeTasks, calendarWeek, day, metrics, money, riskFor, waiting, settlement } from '../domain/helpers.ts'
import { go, useWorkspace } from './workspace'
import { Badge, Button, Empty, More, Panel, Status, Modal, Field } from './ui'

function action(t: Task) {
  switch (t.state) {
    case '招募中':
      return t.applicants.length ? '审核报名' : '指派零工'
    case '待付款':
      return '确认付款'
    case '验收中':
      return '查看并反馈'
    case '进行中':
      return '查看进度'
    default:
      return '查看详情'
  }
}
function nextStep(t: Task, names: string[]) {
  switch (t.state) {
    case '验收中':
      return ['验收', (names.join('、') || '执行人') + '已提交成果，等待验收反馈']
    case '招募中':
      return [
        '审批',
        t.applicants.length
          ? t.applicants.length + ' 位报名者待审核，任务尚未开工'
          : '等待报名，可直接指派在库零工',
      ]
    case '待付款':
      return ['结算', '成果已验收，等待结算 ' + money(settlement(t), 2)]
    case '进行中':
      return ['跟进', t.done + ' / ' + t.points.length + ' 个检查点已确认，' + t.due + ' 截止']
    default:
      return [t.state, t.desc]
  }
}
function elapsed(date: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000))
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + '分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + '小时前'
  return Math.floor(minutes / 1440) + '天前'
}
export function NoticeRow({ item, showRead = false }: { item: Notice; showRead?: boolean }) {
  const { commit } = useWorkspace()
  return (
    <button
      className={'notice-row' + (showRead && item.read ? ' read' : '')}
      onClick={async () => {
        if (item.read || (await commit({ type: 'notice.read', id: item.id })) !== null) go(item.url)
      }}
    >
      <span className={'notice-ico' + (item.kind === '审' ? ' green' : '')}>{item.kind}</span>
      <div>
        <strong>{item.title}</strong>
        <small>{item.text}</small>
      </div>
      <time>{elapsed(item.at)}</time>
      {showRead && <ChevronRight size={16} />}
    </button>
  )
}
export function CreditButton({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) {
  const { viewer, w, commit } = useWorkspace()
  const [amount, setAmount] = useState('')
  const [open, setOpen] = useState(false)
  if (viewer.role !== '企业管理员') return null
  async function credit() {
    if (await commit({ type: 'fund.credit', amount: Number(amount) }, '模拟充值已入账')) {
      setOpen(false)
      setAmount('')
      onSaved?.()
    }
  }
  return (
    <>
      <Button size={compact ? 'sm' : ''} tone="primary" onClick={() => setOpen(true)}>
        {compact ? '充值' : '模拟充值'}
      </Button>
      {open && (
        <Modal title="模拟充值" close={() => setOpen(false)} save={credit} submit="确认模拟充值" width={448}>
          <p className="explain">仅增加本工作区的模拟余额，不会发生真实转账。当前余额 {money(w.balance, 2)}。</p>
          <Field label="充值金额（元）" required>
            <input
              autoFocus
              required
              type="number"
              min="0.01"
              max="999999999"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="请输入金额，最多两位小数"
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
function MoneyCard() {
  const { w, viewer } = useWorkspace()
  if (w.dashboard === 'trend')
    return (
      <div className="money-card balance-card">
        <div className="balance-total">
          <b aria-label={'可用余额 ' + money(w.balance, 2)}>
            <span>¥</span> {money(w.balance, 2).slice(1)}
          </b>
          <CreditButton compact />
        </div>
        <div className="balance-split">
          <div>
            <small>托管资金</small>
            <b>{money(metrics(w).escrow, 2)}</b>
          </div>
          <div>
            <small>待结算</small>
            <b>{money(waiting(w), 2)}</b>
          </div>
        </div>
      </div>
    )
  return (
    <button
      className="money-card"
      onClick={() => go(viewer.role === '企业管理员' ? '/finance' : '/tasks?tab=待付款')}
    >
      <div>
        <span>¥</span> {money(w.balance, 2).slice(1)}
      </div>
      <div>
        <span>可用余额</span> {money(w.balance, 2)}
      </div>
      <div>
        <span>待结算</span> {money(waiting(w), 2)}
      </div>
    </button>
  )
}
function TrendGraph({ values, labels }: { values: number[]; labels: string[] }) {
  const gradientId = useId()
  const max = Math.max(1, ...values)
  const data = values.map((v, i) => [(i * 100) / values.length, 31 - (v * 28) / max])
  const area = 'M0 34 ' + data.map(([x, y]) => 'H' + x + ' V' + y).join(' ') + ' H100 V34 Z'
  return (
    <svg
      className="trend-graph"
      viewBox="0 0 100 34"
      preserveAspectRatio="none"
      role="img"
      aria-label={labels.map((l, i) => l + ' ' + values[i]).join('，')}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#257ef7" stopOpacity=".25" />
          <stop offset="1" stopColor="#fff" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <path d={area} fill={'url(#' + gradientId + ')'} />
      {data.map(([x, y], i) => (
        <path
          key={i}
          d={'M' + (x + 0.6) + ' ' + y + 'h' + (100 / values.length - 1.2)}
          stroke={y === 31 ? '#dce5f2' : '#2783fc'}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        >
          <title>
            {labels[i]} · {values[i]}
          </title>
        </path>
      ))}
    </svg>
  )
}
function Trends({ tasks }: { tasks: Task[] }) {
  const { w } = useWorkspace()
  const week = calendarWeek()
  const now = tasks.filter((t) => t.state === '进行中')
  const counts = week.map((d) => now.filter((t) => t.due === d).length)
  const late = now.filter((t) => t.due < day())
  const ranges = [
    late.filter((t) => t.due === day(-1)).length,
    late.filter((t) => t.due === day(-2) || t.due === day(-3)).length,
    late.filter((t) => t.due < day(-3)).length,
  ]
  const delayLabels = ['1天', '2–3天', '超过3天']
  const nums = ['低', '中', '高'].map((risk) => now.filter((t) => riskFor(t) === risk).length)
  const joined = week.map((d) => w.workers.filter((p) => p.joinedOn === d).length)
  const dateLabel = (d: string) => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日'
  return (
    <div className="trend-grid">
      <button
        title="按任务风险分组。低风险为顺利，中风险需反馈，高风险需排查阻塞"
        onClick={() => go('/tasks?tab=进行中')}
      >
        <span>进行中任务</span>
        <b>{now.length}</b>
        <div className="chart-strip">
          {nums.map((n, i) => (
            <i key={i} style={{ flex: n }} />
          ))}
        </div>
        <small className="chart-key">
          {['顺利', '待反馈', '阻塞'].map((name, i) => (
            <span key={name}>
              {name} {nums[i]}
            </span>
          ))}
        </small>
      </button>
      <button onClick={() => go('/tasks?tab=进行中&week=1')}>
        <span>本周待交付</span>
        <b>{counts.reduce((a, b) => a + b, 0)}</b>
        <TrendGraph values={counts} labels={week} />
        <small>
          {dateLabel(week[0])}–{dateLabel(week[6])}
        </small>
      </button>
      <button onClick={() => go('/tasks?late=1')}>
        <span>逾期任务</span>
        <b>{late.length}</b>
        <TrendGraph values={ranges} labels={delayLabels} />
        <small className="chart-key range-key">
          {delayLabels.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </small>
      </button>
      <button onClick={() => go('/workers')}>
        <span>可邀约的零工</span>
        <b>{w.workers.length}</b>
        <TrendGraph values={joined} labels={week} />
        <small>本周一至周日入库人数</small>
      </button>
    </div>
  )
}
export function Dashboard() {
  const { w, viewer } = useWorkspace()
  const m = metrics(w),
    trend = w.dashboard === 'trend'
  const all = activeTasks(w)
  const list = useMemo(
    () =>
      activeTasks(w)
        .filter((t) => t.state !== '已完成')
        .sort((a, b) => {
          const rank = (t: Task) =>
            t.state === '验收中'
              ? 0
              : t.state === '招募中' && t.applicants.length
                ? 1
                : t.state === '待付款'
                  ? 2
                  : t.state === '招募中'
                    ? 3
                    : 4
          return rank(a) - rank(b)
        })
        .slice(0, 2),
    [w],
  )
  const stats = [
    ['待审核报名', m.review, '确认人选，推进任务开工', '/tasks?tab=招募中&review=1', Stamp],
    ['进行中任务', m.working, '跟踪检查点与交付风险', '/tasks?tab=进行中', Clock3],
    ['待验收交付', m.inspect, '查看成果并作出验收决定', '/tasks?tab=验收中', Flag],
    ['可邀约的零工', m.available, '从企业零工库中选择人选', '/workers', UsersRound],
  ] as const
  return (
    <div className={'dashboard' + (trend ? ' trend' : '')}>
      <div className="welcome">
        <span className="mascot">
          <img src="/brand.svg" alt="" />
        </span>
        <div className="headline">
          <h1>
            {trend ? (
              'Welcome Back，' + viewer.name[0]
            ) : (
              <>
                <span>把协作，</span>变成交付。
              </>
            )}
          </h1>
          <p>{trend ? '从最需要你决策的事项开始' : '今天从最需要你决策的事项开始'}，让每一次交付有序向前。</p>
        </div>
        <Button tone="primary" onClick={() => go('/publish')}>
          <Plus size={15} />
          发布任务
        </Button>
      </div>
      {trend ? (
        <Trends tasks={all} />
      ) : (
        <div className="home-metrics">
          {stats.map(([name, value, desc, url, Mark]) => (
            <button className="metric" key={name} onClick={() => go(url)}>
              <span className="metric-icon">
                <ClipboardMinus size={21} strokeWidth={1.6} />
              </span>
              <span className="metric-copy">
                <span>{name}</span>
                <b>{value}</b>
                <small>{desc}</small>
              </span>
              <Mark className="watermark" size={108} strokeWidth={2.2} />
            </button>
          ))}
        </div>
      )}
      <div className="dash-panels">
        <Panel
          className="focus"
          title={trend ? '需要我处理的任务' : '需要关注的任务'}
          extra={<More onClick={() => go('/tasks')} />}
        >
          <div className="dash-list">
            {list.map((t, i) => {
              const project = w.projects.find((p) => p.id === t.projectId)
              const role = w.roles.find((r) => r.id === t.roleId)
              const [step, summary] = nextStep(
                t,
                w.workers.filter((v) => t.assigned.includes(v.id)).map((v) => v.name),
              )
              return (
                <div className="priority" key={t.id}>
                  {trend && (
                    <span className="priority-icon" aria-hidden="true">
                      !
                    </span>
                  )}
                  <a href={'#/tasks/' + t.id} className="focus-name">
                    <div>
                      <strong>{t.name}</strong>
                      {trend ? (
                        <span className={'step-name' + (t.state === '招募中' ? ' approval' : '')}>{step}</span>
                      ) : (
                        <Status value={t.state} />
                      )}
                    </div>
                    <small>
                      {trend
                        ? summary
                        : [project?.name, role?.category === '文案' ? '内容策划' : role?.desc]
                            .filter(Boolean)
                            .join(' · ')}
                    </small>
                  </a>
                  <div className="cell">
                    <small>预算</small>
                    <strong className="amount">{money(t.budget)}</strong>
                  </div>
                  <div className="cell task-role">
                    <small>角色</small>
                    <strong>{role?.name}</strong>
                  </div>
                  <div className="cell task-risk">
                    <small>风险</small>
                    <Badge color={riskFor(t) === '低' ? 'green' : riskFor(t) === '中' ? 'orange' : 'red'}>
                      {riskFor(t)}
                    </Badge>
                  </div>
                  <Button
                    tone={trend ? (i === 0 ? 'primary' : 'default') : 'blue'}
                    size="sm"
                    onClick={() => go('/tasks/' + t.id)}
                  >
                    {t.state === '待付款' && viewer.role !== '企业管理员' ? '查看详情' : action(t)}
                  </Button>
                </div>
              )
            })}
            {!list.length &&
              (viewer.role === '企业管理员' && w.members.length === 1 && !w.tasks.length ? (
                <Empty
                  action={
                    <Button size="sm" tone="blue" onClick={() => go('/members')}>
                      <UsersRound size={16} />
                      邀请同事
                    </Button>
                  }
                >
                  添加团队成员，一起发布任务与验收交付
                </Empty>
              ) : (
                <Empty>暂无需要关注的任务</Empty>
              ))}
          </div>
        </Panel>
        <Panel
          className="updates"
          title={trend ? '最近动态' : '待办与通知'}
          extra={<More onClick={() => go('/notifications')} />}
        >
          <div className="dash-list">
            {w.notices.slice(0, 2).map((n) => (
              <NoticeRow key={n.id} item={n} />
            ))}
            {!w.notices.length && <Empty>暂无新通知</Empty>}
          </div>
        </Panel>
        <Panel
          className="funds"
          title={trend ? '资金与资源' : '资金概览'}
          extra={
            !trend && (
              <button
                className="more"
                aria-label={viewer.role === '企业管理员' ? '财务中心' : '待付款任务'}
                onClick={() => go(viewer.role === '企业管理员' ? '/finance' : '/tasks?tab=待付款')}
              >
                <ChevronRight size={18} />
              </button>
            )
          }
        >
          <MoneyCard />
        </Panel>
      </div>
    </div>
  )
}

import { useMemo } from 'react'
import { ChevronRight, ClipboardMinus, Clock3, Flag, UserRound, UsersRound, Plus } from 'lucide-react'
import type { Task, Notice } from '../domain/model.ts'
import { admin } from '../domain/constants.ts'
import { activeTasks, calendarWeek, day, metrics, money, riskFor, waiting } from '../domain/helpers.ts'
import { go, useWorkspace } from './workspace'
import { Badge, Button, Empty, More, Panel, Status } from './ui'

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
function elapsed(date: string) {
  const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86400000))
  return elapsed ? elapsed + '天前' : '今天'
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
function MoneyCard() {
  const { w } = useWorkspace()
  return (
    <button className="money-card" onClick={() => go('/finance')}>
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
function TrendGraph({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const data = values.map((v, i) => [(i * 100) / values.length, 31 - (v * 28) / max])
  const area = 'M0 34 ' + data.map(([x, y]) => 'H' + x + ' V' + y).join(' ') + ' H100 V34 Z'
  return (
    <svg className="trend-graph" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#257ef7" stopOpacity=".25" />
          <stop offset="1" stopColor="#fff" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#trend-fill)" />
      {data.map(([x, y], i) => (
        <path
          key={i}
          d={'M' + (x + 0.6) + ' ' + y + 'h' + (100 / values.length - 1.2)}
          stroke={y === 31 ? '#dce5f2' : '#2783fc'}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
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
    late.filter((t) => t.due === day(-2)).length,
    late.filter((t) => t.due < day(-2)).length,
  ]
  const nums = ['招募中', '进行中', '验收中', '待付款'].map(
    (state) => tasks.filter((t) => t.state === state).length,
  )
  const team = ['北京', '成都', '杭州', '上海', '武汉', '深圳', '其他']
  const data = team.map(
    (c, i) => w.workers.filter((p) => (i === 6 ? !team.slice(0, 6).includes(p.city) : p.city === c)).length,
  )
  return (
    <div className="trend-grid">
      <button onClick={() => go('/tasks')}>
        <span>进行中任务</span>
        <b>{now.length}</b>
        <div className="chart-strip">
          {nums.map((n, i) => (
            <i key={i} style={{ flex: n }} />
          ))}
        </div>
        <small>
          招募 {nums[0]}　执行 {nums[1]}　验收 {nums[2]}　待付 {nums[3]}
        </small>
      </button>
      <button onClick={() => go('/tasks?tab=进行中&week=1')}>
        <span>本周待交付</span>
        <b>{counts.reduce((a, b) => a + b, 0)}</b>
        <TrendGraph values={counts} />
        <small>
          {week[0].slice(5)} 至 {week[6].slice(5)}
        </small>
      </button>
      <button onClick={() => go('/tasks?late=1')}>
        <span>逾期任务</span>
        <b>{late.length}</b>
        <TrendGraph values={ranges} />
        <small>1 天　　　　 2 天　　　 3 天以上</small>
      </button>
      <button onClick={() => go('/workers')}>
        <span>可邀约的零工</span>
        <b>{w.workers.length}</b>
        <TrendGraph values={data} />
        <small>在库零工城市分布</small>
      </button>
    </div>
  )
}
export function Dashboard() {
  const { w } = useWorkspace()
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
    ['待审核报名', m.review, '确认人选，推进任务开工', '/tasks?tab=招募中&review=1', UserRound],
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
              'Welcome Back，' + admin[0]
            ) : (
              <>
                <span>把协作，</span>变成交付。
              </>
            )}
          </h1>
          <p>今天从最需要你决策的事项开始，让每一次交付有序向前。</p>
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
            {list.map((t) => {
              const project = w.projects.find((p) => p.id === t.projectId)
              const role = w.roles.find((r) => r.id === t.roleId)
              return (
                <div className="priority" key={t.id}>
                  <a href={'#/tasks/' + t.id} className="focus-name">
                    <div>
                      <strong>{t.name}</strong>
                      <Status value={t.state} />
                    </div>
                    <small>
                      {[project?.name, role?.category === '文案' ? '内容策划' : role?.desc]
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
                  <Button tone={trend ? 'primary' : 'blue'} size="sm" onClick={() => go('/tasks/' + t.id)}>
                    {action(t)}
                  </Button>
                </div>
              )
            })}
            {!list.length && <Empty>暂无需要关注的任务</Empty>}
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
            <button className="more" aria-label="财务中心" onClick={() => go('/finance')}>
              <ChevronRight size={18} />
            </button>
          }
        >
          <MoneyCard />
        </Panel>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { ArrowUpRight, ChevronRight, MapPin, Plus } from 'lucide-react'
import { money, taskProgress, when } from '../domain/helpers.ts'
import type { Task, Worker } from '../domain/model.ts'
import { go, useRoute, useWorkspace } from './workspace'
import {
  Button,
  Badge,
  Empty,
  Field,
  Files,
  Choice,
  PageTitle,
  Panel,
  AttachmentList,
  Modal,
  SearchBox,
  Tabs,
  Stats,
} from './ui'
import { Stage, Info, TaskModal, Timeline } from './Details'

function MyProfile({ profile }: { profile: Worker }) {
  const { commit, busy, w } = useWorkspace()
  const current = { city: profile.city, role: profile.role, bio: profile.bio, samples: profile.samples || [] }
  const [draft, setDraft] = useState<{ source: string; data: typeof current }>()
  const form = draft?.data ?? current
  const revision = JSON.stringify(current)
  const changed = !!draft && draft.source !== revision
  const update = (part: Partial<typeof current>) =>
    setDraft((prev) => ({ source: prev?.source ?? revision, data: { ...(prev?.data ?? current), ...part } }))
  const [sending, setSending] = useState(false)
  return (
    <div className="constrained">
      <PageTitle title="我的资料" sub="用于企业审核与任务分派。" />
      <Panel className="form-panel" title={profile.name + ' · ' + profile.level}>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              !busy &&
              !changed &&
              !sending &&
              (await commit({ type: 'worker.profile', data: form }, '资料和代表作品已保存'))
            )
              setDraft(undefined)
          }}
        >
          {changed && (
            <div className="form-error" role="alert">
              资料已在其他页面更新，当前输入已保留。
              <button className="link" type="button" disabled={sending} onClick={() => setDraft(undefined)}>
                放弃本页修改并加载最新内容
              </button>
            </div>
          )}
          <div className="form-grid">
            <Field label="城市" required>
              <input
                value={form.city}
                onChange={(e) => update({ city: e.target.value })}
                required
                maxLength={80}
              />
            </Field>
            <Field label="任务角色" required>
              <Choice value={form.role} items={w.roles.map((r) => r.name)} onChange={(role) => update({ role })} />
            </Field>
            <Field label="个人简介" full>
              <textarea value={form.bio} onChange={(e) => update({ bio: e.target.value })} maxLength={250} />
            </Field>
          </div>
          <Files
            title="代表作品"
            setBusy={setSending}
            value={form.samples}
            onChange={(samples) => update({ samples })}
          />
          <div className="actions">
            <Button type="submit" tone="primary" disabled={busy || sending || changed}>
              保存资料
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  )
}
const mineState = (t: Task) =>
  t.archived ? '已归档' : t.state === '招募中' ? (t.assigned.length ? '已指派' : '待审核') : t.state
function MyTask({ task: t }: { task: Task }) {
  const { w, commit } = useWorkspace()
  const [action, setAction] = useState<'' | 'punch' | 'log' | 'submit' | 'dispute'>('')
  const [reason, setReason] = useState('')
  const assigned = t.assigned.length > 0
  const active = assigned && !t.archived && t.state === '进行中'
  const dispute = w.disputes.find((d) => d.taskId === t.id && !d.result)
  const last = w.disputes.find((d) => d.taskId === t.id)
  const point = t.points[t.done]
  const close = () => setAction('')
  return (
    <>
      <PageTitle
        title={t.name}
        sub={'任务编号　#' + t.code}
        back="/work"
        actions={<Badge color="blue">{mineState(t)}</Badge>}
      />
      <Stage task={t} />
      {dispute ? (
        <div className="callout">争议待处理　{dispute.reason}</div>
      ) : last ? (
        <div className="callout">争议处理结果　{last.result}</div>
      ) : null}
      <div className="detail-grid">
        <Panel
          className="full"
          title={active ? '任务执行' : '任务状态'}
          extra={
            assigned &&
            !t.archived &&
            !dispute && (
              <Button size="xs" onClick={() => setAction('dispute')}>
                发起争议
              </Button>
            )
          }
        >
          <div className="execution">
            <strong>
              {t.archived
                ? '这项任务已归档'
                : !assigned
                  ? '报名已提交，等待企业审核。'
                  : active
                    ? point
                      ? '当前检查点 · ' + point.name
                      : '全部检查点已确认，可以提交验收。'
                    : t.state === '招募中'
                      ? '已确认指派，等待人员到齐。'
                      : t.state === '验收中'
                        ? '已提交成果，等待企业验收。'
                        : t.state === '待付款'
                          ? '已通过验收，等待财务模拟结算。'
                          : '任务已完成，模拟结算已记录。'}
            </strong>
            {active && (
              <div className="actions">
                <Button size="sm" onClick={() => setAction('punch')}>
                  <MapPin size={15} />
                  工作打卡
                </Button>
                <Button size="sm" tone={point ? 'primary' : 'default'} onClick={() => setAction('log')}>
                  <Plus size={14} />
                  提交工作日志
                </Button>
                {!point && (
                  <Button size="sm" tone="primary" onClick={() => setAction('submit')}>
                    提交验收
                  </Button>
                )}
              </div>
            )}
          </div>
          {active && point && <small>请通过工作日志上传阶段成果，企业负责人确认后即可推进下一检查点。</small>}
        </Panel>
        <Panel title="任务基本信息" className={!assigned ? 'full' : ''}>
          <Info
            rows={[
              ['任务角色', w.roles.find((r) => r.id === t.roleId)?.name],
              ['单人预算', money(t.fee, 2)],
              ['任务描述', t.desc],
              ['能力要求', t.requirements],
              ['工作地点', [t.location, t.city].filter(Boolean).join(' · ')],
              ['工作时间', when(t.start) + ' — ' + when(t.due)],
              [
                '任务附件',
                t.files.length ? <AttachmentList value={t.files} /> : assigned ? '无附件' : '指派后可见',
              ],
            ]}
          />
        </Panel>
        {assigned && (
          <>
            <Panel title="执行检查点">
              <div className="worker-checkpoints">
                {t.points.map((p, i) => (
                  <details key={i} open={i === t.done}>
                    <summary>
                      <b>
                        {i + 1}　{p.name}
                      </b>
                      <small>{i < t.done ? '已完成' : i === t.done && active ? '进行中' : '待开始'}</small>
                    </summary>
                    <Info
                      rows={[
                        ['计划日期', when(p.date)],
                        ['交付物', p.deliverable],
                        ['格式', p.format],
                        ['说明', p.description],
                      ]}
                    />
                  </details>
                ))}
              </div>
            </Panel>
            <Panel title="工作日志">
              <Timeline items={t.logs} />
            </Panel>
            <Panel title="打卡记录">
              <Timeline items={t.punches} />
            </Panel>
          </>
        )}
      </div>
      {action === 'dispute' ? (
        <Modal
          title="发起争议"
          close={close}
          submit="提交争议"
          save={async () => {
            if (await commit({ type: 'dispute.create', taskId: t.id, reason }, '已提交给企业处理')) close()
          }}
        >
          <Field required label="争议说明">
            <textarea value={reason} required maxLength={5000} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </Modal>
      ) : (
        action && <TaskModal t={t} close={close} op={action} />
      )}
    </>
  )
}
export function WorkerPortal() {
  const { section, id } = useRoute()
  const { w } = useWorkspace()
  const [tab, setTab] = useState('全部')
  const [q, setQ] = useState('')
  if (section === 'profile') return <MyProfile profile={w.workers[0]} />
  if (section === 'work' && id) {
    const task = w.tasks.find((t) => t.id === id)
    return task ? (
      <MyTask key={id} task={task} />
    ) : (
      <Empty
        action={
          <a className="link" href="#/work">
            返回我的任务
          </a>
        }
      >
        任务已结束招募或不可访问
      </Empty>
    )
  }
  const tasks = w.tasks.filter(
    (t) => t.name.toLowerCase().includes(q.trim().toLowerCase()) && (tab === '全部' || mineState(t) === tab),
  )
  return (
    <>
      <PageTitle
        title="我的任务"
        sub="查看报名进展、提交工作记录和交付成果。"
        actions={
          <Button tone="primary" onClick={() => go('/profile')}>
            完善资料
            <ArrowUpRight size={16} />
          </Button>
        }
      />
      <Stats
        items={['待审核', '进行中', '验收中', '已完成'].map((label) => ({
          label,
          value: w.tasks.filter((t) => mineState(t) === label).length,
          onClick: () => setTab(label),
        }))}
      />
      <Panel title="任务列表" className="list-panel">
        <div className="tools">
          <Tabs
            tabs={['全部', '待审核', '已指派', '进行中', '验收中', '待付款', '已完成', '已归档']}
            value={tab}
            onChange={setTab}
          />
          <SearchBox placeholder="搜索任务名称" value={q} onChange={setQ} />
        </div>
        <div className="worker-tasks">
          {tasks.map((t) => (
            <a key={t.id} href={'#/work/' + t.id}>
              <div>
                <strong>{t.name}</strong>
                <small>
                  {when(t.start)} — {when(t.due)}
                </small>
              </div>
              <Badge color={t.state === '已完成' ? 'green' : 'blue'}>{mineState(t)}</Badge>
              <div>
                <small>进度</small>
                {taskProgress(t)}%
              </div>
              <div>
                <small>单人预算</small>
                {money(t.fee, 2)}
              </div>
              <ChevronRight size={16} />
            </a>
          ))}
          {!tasks.length && (
            <Empty>
              {w.tasks.length ? '暂无符合条件的任务' : '暂无任务。企业邀请报名或直接指派后，任务会出现在此处。'}
            </Empty>
          )}
        </div>
      </Panel>
    </>
  )
}

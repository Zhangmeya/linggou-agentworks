import { useState } from 'react'
import type { ReactNode } from 'react'
import { Check, ChevronRight, MapPin, Plus } from 'lucide-react'
import type { Task, Worker, Command, Attachment, LogEntry, Role } from '../domain/model.ts'
import { money, settlement, stamp, taskProgress, when } from '../domain/helpers.ts'
import { analyzeTask } from '../domain/assistant.ts'
import { assistantEnabled } from '../domain/helpers.ts'
import { go, useWorkspace, useRoute, listReturn } from './workspace'
import { Invite } from './Invitation'
import {
  AttachmentList,
  Avatar,
  Badge,
  Button,
  Confirm,
  Empty,
  Field,
  Files,
  Group,
  Modal,
  PageTitle,
  Panel,
  RoleAvatar,
  SearchBox,
} from './ui'

export function Info({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="info">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Profile({ worker, close, choose }: { worker: Worker; close: () => void; choose?: () => void }) {
  const { w } = useWorkspace()
  const history = w.tasks.filter((task) => task.state === '已完成' && task.assigned.includes(worker.id))
  return (
    <Modal
      title="零工资料"
      close={close}
      width={510}
      footer={
        choose && (
          <footer className="modal-actions">
            <Button onClick={close}>关闭</Button>
            <Button tone="primary" onClick={choose}>
              选择执行人
            </Button>
          </footer>
        )
      }
    >
      <div className="worker-name">
        <Avatar index={worker.avatar} size={60} />
        <div>
          <h2>{worker.name}</h2>
          <small>
            {worker.role}　{worker.city}　{worker.level}
          </small>
        </div>
      </div>
      <p className="explain">{worker.bio || '暂无个人简介'}</p>
      <Info
        rows={[
          ['个人评分', worker.rating ? worker.rating + ' 分' : '暂无评分'],
          ['完成任务', worker.count + ' 项'],
          ['履约完成率', worker.count ? worker.completion + '%' : '暂无记录'],
        ]}
      />
      <div>
        <h3>代表作品</h3>
        {worker.samples?.length ? <AttachmentList value={worker.samples} /> : null}
        {!!worker.works.length && (
          <div className="portfolio">
            {worker.works.map((name, i) => (
              <article key={name}>
                <strong>{name}</strong>
                <small>{i ? '项目交付' : '方案提案'} · 示例作品</small>
              </article>
            ))}
          </div>
        )}
        {!worker.works.length && !worker.samples?.length && <small>暂未添加作品</small>}
      </div>
      {!!history.length && (
        <div>
          <h3>本企业交付记录</h3>
          {history.map((t) => (
            <a className="worker-history" href={'#/tasks/' + t.id} key={t.id} onClick={close}>
              <span>{t.name}</span>
              <small>已完成</small>
              <ChevronRight size={15} />
            </a>
          ))}
        </div>
      )}
    </Modal>
  )
}
export function Timeline({ items }: { items: LogEntry[] }) {
  return (
    <div className="timeline">
      {items.length ? (
        items.map((it, i) => (
          <article key={it.at + i}>
            <time>
              {stamp(it.at)}
              {it.actor && !it.text.startsWith(it.actor + ' · ') && (
                <small className="log-person">{it.actor}</small>
              )}
            </time>
            <div>
              {it.text}
              {it.files && <AttachmentList value={it.files} />}
            </div>
          </article>
        ))
      ) : (
        <small>暂无记录</small>
      )}
    </div>
  )
}
export function Stage({ task: t }: { task: Task }) {
  const stage = ['招募中', '进行中', '验收中', '待付款', '已完成'].indexOf(t.state) + 1
  const value = taskProgress(t)
  return (
    <div className="stage">
      <div className="steps">
        {['发布任务', '招募与指派', '执行检查点', '交付验收', '任务完成'].map((l, i) => (
          <span key={l} className={i <= stage ? 'passed' : ''}>
            <i>{i < stage ? <Check size={15} /> : i + 1}</i>
            {l}
          </span>
        ))}
      </div>
      <div className="progress-summary">
        <h2>任务进度</h2>
        <span>
          <i style={{ width: value + '%' }} />
        </span>
        <b>
          {value}
          <small>%</small>
        </b>
      </div>
    </div>
  )
}
type Act = Extract<Command, { type: 'task.action' }>['action']
const actionText: Record<Act, string> = {
  log: '添加工作日志',
  punch: '工作打卡',
  point: '确认检查点',
  submit: '提交验收',
  approve: '验收通过',
  return: '退回修改',
  pay: '确认付款',
}
export function TaskModal({ t, op, close }: { t: Task; op: Act; close: () => void }) {
  const { w, commit, toast } = useWorkspace()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<Attachment[]>([])
  const [sending, setSending] = useState(false)
  const point = t.points[t.done]
  const assign = t.assigned.map((id) => w.workers.find((p) => p.id === id)?.name).join('、')
  const required = op === 'return' || op === 'submit' || op === 'log'
  async function save() {
    if (sending) return toast('文件上传中，请稍候', true)
    if (required && !text.trim() && !files.length)
      return toast(op === 'return' ? '请说明修改要求' : '请添加说明或附件', true)
    if (
      (await commit(
        { type: 'task.action', id: t.id, action: op, text, files },
        op === 'pay' ? '模拟结算成功，已记录到财务中心' : actionText[op] + '成功',
      )) !== null
    )
      close()
  }
  return (
    <Modal
      title={actionText[op]}
      record={{
        id: t.id,
        state: t.state,
        archived: t.archived,
        done: t.done,
        point: op === 'point' ? point : undefined,
      }}
      width={520}
      close={close}
      save={save}
      danger={op === 'return'}
      submit={op === 'pay' ? '确认模拟付款' : '确认'}
    >
      {op === 'point' && point && (
        <Info
          rows={[
            ['检查点', point.name],
            ['类型', point.type],
            ['进度', point.percent + '%'],
            ['计划日期', when(point.date)],
            ['交付物', point.deliverable],
            ['格式', point.format],
            ['交付说明', point.description],
          ]}
        />
      )}
      {op === 'pay' ? (
        <>
          <Info
            rows={[
              ['任务', t.name],
              ['收款人', assign],
              ['单人预算', money(t.fee, 2) + ' × ' + t.people + ' 人'],
              ['结算金额', money(settlement(t), 2)],
            ]}
          />
          <p className="explain">仅在工作区账目中模拟结算，不会发起真实转账。确认后任务将标记为已完成。</p>
        </>
      ) : (
        <>
          {op === 'approve' && (
            <p className="explain">确认「{t.name}」的交付成果符合要求后，任务将进入待付款列表。</p>
          )}
          <Field
            label={
              op === 'return' ? '修改要求' : op === 'submit' ? '交付说明' : op === 'log' ? '工作内容' : '备注'
            }
            required={op === 'return'}
          >
            <textarea
              placeholder={required ? '请填写内容' : '选填'}
              autoFocus
              value={text}
              maxLength={5000}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          {['submit', 'log', 'point'].includes(op) && (
            <Files value={files} onChange={setFiles} setBusy={setSending} />
          )}
        </>
      )}
    </Modal>
  )
}
function RoleDetails({ task, role, close }: { task: Task; role: Role; close: () => void }) {
  return (
    <Modal title="任务角色详情" width={490} close={close}>
      <div className="worker-name">
        <RoleAvatar role={role} size={50} />
        <div>
          <h2>{role.name}</h2>
          <small>{role.desc}</small>
        </div>
      </div>
      <Info
        rows={[
          ['需要人数', task.people + ' 人'],
          ['单人预算', money(task.fee, 2)],
          ['交付周期', task.duration + ' 天'],
          ['技术要求', task.skills.join(' / ')],
          ['能力要求', task.requirements],
        ]}
      />
    </Modal>
  )
}
export function TaskDetail({ task: t }: { task: Task }) {
  const { w, commit, viewer } = useWorkspace()
  const canPay = viewer.role === '企业管理员'
  const { params } = useRoute()
  const returnPath = listReturn(params.get('from'), '/tasks')
  const [modal, setModal] = useState<Act | 'analysis' | 'role' | 'picker' | 'invite' | ''>('')
  const [person, setPerson] = useState<Worker>()
  const [assign, setAssign] = useState<Worker>()
  const [q, setQ] = useState('')
  const [point, setPoint] = useState(-1)
  const role = w.roles.find((r) => r.id === t.roleId)
  const project = w.projects.find((p) => p.id === t.projectId)
  const people = t.assigned.map((id) => w.workers.find((w) => w.id === id)!).filter(Boolean)
  const applicants = t.applicants.map((id) => w.workers.find((w) => w.id === id)!).filter(Boolean)
  const active = t.state === '进行中'
  const hiring = t.state === '招募中'
  const pending = t.state === '待付款'
  const review = t.state === '验收中'
  const dispute = w.disputes.some((d) => d.taskId === t.id && !d.result)
  const editable = (active || hiring) && !t.archived
  const delivery = t.logs.find((l) => l.kind === 'submit' || (!l.kind && l.text.startsWith('已提交成果验收')))
  const close = () => setModal('')
  const choose = (p: Worker) => {
    close()
    setPerson(undefined)
    setAssign(p)
  }
  async function confirmAssign() {
    if (
      assign &&
      (await commit({ type: 'task.assign', id: t.id, workerId: assign.id }, '已确认执行人 ' + assign.name)) !==
        null
    )
      setAssign(undefined)
  }
  const roleName = role?.name || '—'
  const candidates = w.workers
    .filter(
      (p) =>
        !t.assigned.includes(p.id) &&
        (p.name + p.role + p.bio + p.city).toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.role === roleName) - Number(a.role === roleName))
  const chosen = t.points[point]
  return (
    <>
      <PageTitle
        title={
          t.name.length > 20 ? (
            <span className="long-heading" title={t.name}>
              {t.name}
            </span>
          ) : (
            t.name
          )
        }
        back={returnPath}
        sub={'任务编号　#' + t.code}
        actions={
          <Button
            tone="primary"
            disabled={!assistantEnabled(w)}
            title={assistantEnabled(w) ? '基于工作区规则分析' : '本地助手已停用'}
            onClick={() => setModal('analysis')}
          >
            AI 分析任务
          </Button>
        }
      />
      <Stage task={t} />
      {t.archived && (
        <div className="callout">
          此任务已归档。
          <a className="link" href="#/archive">
            查看归档记录
          </a>
        </div>
      )}
      {dispute && (
        <div className="callout">
          有争议待解决，暂不能确认验收或结算。
          <a href="#/disputes" className="link">
            处理争议
          </a>
        </div>
      )}
      <div className="detail-grid">
        {hiring ? (
          <Panel
            className="full candidates"
            title={'执行人审核（' + applicants.length + '）'}
            extra={
              !t.archived && (
                <div className="actions">
                  <Button size="xs" onClick={() => setModal('invite')}>
                    邀请报名
                  </Button>
                  <Button size="xs" onClick={() => setModal('picker')}>
                    从零工库指派
                  </Button>
                </div>
              )
            }
          >
            {!!people.length && (
              <div className="callout">
                已选 {people.map((p) => p.name).join('、')}，还需 {t.people - people.length} 人。
              </div>
            )}
            {applicants.map((p) => (
              <div className="person-row" key={p.id}>
                <Avatar index={p.avatar} />
                <strong>{p.name}</strong>
                <span>{p.role}</span>
                <span>评分 {p.rating || '—'}</span>
                <span>完成 {p.count} 项任务</span>
                <div className="actions">
                  <Button size="sm" onClick={() => setPerson(p)}>
                    查看作品
                  </Button>
                  <Button size="sm" tone="primary" disabled={t.archived} onClick={() => choose(p)}>
                    选择ta
                  </Button>
                </div>
              </div>
            ))}
            {!applicants.length && (
              <Empty>{t.archived ? '暂无报名' : '暂无报名，可邀请零工报名或直接指派执行人。'}</Empty>
            )}
          </Panel>
        ) : active ? (
          <Panel className="full" title="任务执行" extra={<Badge color="blue">进行中</Badge>}>
            <div className="execution">
              <div className="people">
                {people.map((p) => (
                  <button key={p.id} className="worker-name" onClick={() => setPerson(p)}>
                    <Avatar index={p.avatar} size={36} />
                    <strong>{p.name}</strong>
                    <small>{p.role}</small>
                  </button>
                ))}
              </div>
              <span>{t.points[t.done] ? '当前检查点 · ' + t.points[t.done].name : '检查点已全部确认'}</span>
              {!t.archived && (
                <Button
                  tone="primary"
                  size="sm"
                  onClick={() => setModal(t.done < t.points.length ? 'point' : 'submit')}
                >
                  {t.done < t.points.length ? '确认检查点' : '提交验收'}
                </Button>
              )}
            </div>
          </Panel>
        ) : (
          <Panel
            className="full"
            title={t.state === '已完成' ? '任务完成' : '任务验收'}
            extra={<Badge color={pending ? 'orange' : 'green'}>{t.state}</Badge>}
          >
            <div className="execution review-result">
              <div className="result-copy">
                <strong>{t.name}费用</strong>
                <small>
                  交付物　
                  {delivery?.text.split(' · ').slice(1).join(' · ') ||
                    t.points.at(-1)?.deliverable ||
                    '见工作日志'}
                </small>
                {delivery?.files && <AttachmentList value={delivery.files} />}
              </div>
              <div className="result-copy">
                <span>收款人　{people.map((p) => p.name).join('、')}</span>
                <small>结算方式　模拟付款</small>
              </div>
              <strong className="result-amount">{money(settlement(t))}</strong>
              {!t.archived && review && (
                <div className="actions">
                  <Button size="sm" onClick={() => setModal('return')}>
                    退回修改
                  </Button>
                  <Button size="sm" disabled={dispute} tone="primary" onClick={() => setModal('approve')}>
                    验收通过
                  </Button>
                </div>
              )}
              {!t.archived && pending && !canPay && <Badge color="orange">待财务结算</Badge>}
              {!t.archived && pending && canPay && (
                <Button size="sm" disabled={dispute} tone="primary" onClick={() => setModal('pay')}>
                  确认付款
                </Button>
              )}
              {canPay && t.state === '已完成' && (
                <Button size="sm" onClick={() => go('/finance')}>
                  查看流水
                </Button>
              )}
            </div>
          </Panel>
        )}
        <Panel
          title="任务基本信息"
          extra={
            editable && (
              <Button
                size="sm"
                onClick={() =>
                  go('/publish/' + t.id + (params.has('from') ? '?from=' + encodeURIComponent(returnPath) : ''))
                }
              >
                编辑
              </Button>
            )
          }
        >
          <Info
            rows={[
              ['任务名称', t.name],
              ['任务模式', t.mode],
              ['预算上限', money(t.budget, 2)],
              ['优先级', t.priority],
              [
                '关联项目',
                project && (
                  <a className="link" href={'#/projects/' + project.id}>
                    {project.name}
                  </a>
                ),
              ],
              ['关联里程碑', project?.milestones.find((m) => m.id === t.milestoneId)?.name],
              ['所属用户组', t.group ? <Group value={t.group} /> : null],
              ['任务描述', t.desc],
              ['开始时间', when(t.start)],
              ['截止时间', when(t.due)],
              ['工作地点', [t.location, t.city].filter(Boolean).join(' · ')],
              ['附件', t.files.length ? <AttachmentList value={t.files} /> : null],
            ]}
          />
          <h3 className="role-heading">任务角色</h3>
          <div className="summary-role">
            <RoleAvatar role={role} />
            <span>
              {roleName}（{t.people}）
            </span>
            <strong>{money(t.fee)}</strong>
            {role && (
              <Button size="xs" onClick={() => setModal('role')}>
                查看详情
              </Button>
            )}
          </div>
        </Panel>
        <Panel title="执行检查点">
          <div className="point-list">
            {t.points.map((pt, i) => {
              const done = i < t.done,
                now = i === t.done && active
              return (
                <button key={i} onClick={() => setPoint(i)} className={done ? 'complete' : now ? 'active' : ''}>
                  <i>{done ? <Check size={14} /> : i + 1}</i>
                  <span>
                    <strong>{pt.name}</strong>
                    <small>交付物　{pt.deliverable || '待补充'}</small>
                  </span>
                  <em>{done ? '已完成' : now ? '进行中' : '待开始'}</em>
                </button>
              )
            })}
          </div>
        </Panel>
        <Panel
          title="工作日志"
          extra={
            !t.archived && (
              <Button size="xs" onClick={() => setModal('log')}>
                <Plus size={13} />
                添加日志
              </Button>
            )
          }
        >
          <Timeline items={t.logs} />
        </Panel>
        <Panel
          title="打卡记录"
          extra={
            active &&
            !t.archived && (
              <Button size="xs" onClick={() => setModal('punch')}>
                <MapPin size={13} />
                工作打卡
              </Button>
            )
          }
        >
          <Timeline items={t.punches} />
        </Panel>
      </div>
      {modal === 'analysis' && (
        <Modal title="AI 分析任务" close={close}>
          <p className="explain">{analyzeTask(w, t)}</p>
          <small>根据本地任务记录和进度规则生成。</small>
        </Modal>
      )}
      {modal === 'role' && role && <RoleDetails task={t} role={role} close={close} />}
      {modal === 'invite' && <Invite task={t} close={close} />}
      {modal === 'picker' && (
        <Modal title="从零工库指派" close={close}>
          <SearchBox value={q} onChange={setQ} placeholder="搜索姓名、角色、城市" />
          <div className="picker-list">
            {candidates.map((p) => (
              <button className="worker-option" key={p.id} onClick={() => choose(p)}>
                <Avatar index={p.avatar} size={36} />
                <strong>{p.name}</strong>
                <span>{p.role}</span>
                <small>
                  {p.city} · 评分 {p.rating || '—'}
                </small>
                <ChevronRight size={16} />
              </button>
            ))}
            {!candidates.length && <Empty />}
          </div>
        </Modal>
      )}
      {modal in actionText && <TaskModal op={modal as Act} t={t} close={close} />}
      {chosen && (
        <Modal title={chosen.name} close={() => setPoint(-1)}>
          <Info
            rows={[
              ['检查点类型', chosen.type],
              ['进度百分比', chosen.percent + '%'],
              ['计划日期', when(chosen.date)],
              ['交付物描述', chosen.deliverable],
              ['交付物格式', chosen.format],
              ['交付说明', chosen.description],
            ]}
          />
          {point === t.done && active && !t.archived && (
            <Button
              tone="primary"
              onClick={() => {
                setPoint(-1)
                setModal('point')
              }}
            >
              确认检查点
            </Button>
          )}
        </Modal>
      )}
      {person && (
        <Profile
          worker={person}
          close={() => setPerson(undefined)}
          choose={hiring && !t.archived ? () => choose(person) : undefined}
        />
      )}
      {assign && (
        <Confirm title="确认执行人" submit="确认指派" close={() => setAssign(undefined)} confirm={confirmAssign}>
          将「{t.name}」指派给 {assign.name}，单人预算 {money(t.fee)}。选满 {t.people} 人后，任务将进入执行阶段。
        </Confirm>
      )}
    </>
  )
}

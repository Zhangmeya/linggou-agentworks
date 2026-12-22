import { useState } from 'react'
import { ClipboardCheck, ClipboardMinus, Plus, ShieldCheck, UserRoundPlus } from 'lucide-react'
import areaData from 'china-area-data/data.json'
import { priorities, projectStates } from '../domain/constants.ts'
import type { Milestone, MilestoneInput, Project, ProjectInput } from '../domain/model.ts'
import { activeTasks, money, projectAmounts, projectProgress, projectRisks, when } from '../domain/helpers.ts'
import { analyzeProject } from '../domain/assistant.ts'
import { assistantEnabled } from '../domain/helpers.ts'
import { go, useWorkspace, useRoute, useListRoute, listReturn } from './workspace'
import {
  AddButton,
  Avatar,
  Badge,
  Button,
  Choice,
  Empty,
  Field,
  Group,
  Modal,
  PageTitle,
  Panel,
  SearchBox,
  Stats,
  Status,
  SwitchView,
  Tabs,
} from './ui'
import { Archive, Table, TaskList } from './Lists'
import { Info } from './Details'

const areas: Record<string, Record<string, string>> = areaData
const provinces = Object.values(areas['86'])
function getCities(province: string) {
  const key = Object.keys(areas['86']).find((k) => areas['86'][k] === province)
  if (!key) return []
  const cities = Object.entries(areas[key] || {}).flatMap(([k, v]) =>
    /市辖区|^县$|直辖县|行政区划/.test(v) ? Object.values(areas[k] || {}) : [v],
  )
  return province.endsWith('市') || !cities.length ? [province, ...cities] : cities
}
function ProjectForm({ project, close }: { project?: Project; close: () => void }) {
  const { w, commit, toast, viewer } = useWorkspace()
  const [form, setForm] = useState<ProjectInput>(
    project || {
      name: '',
      owner: w.members.find((m) => m.id === viewer.id)?.name || w.members[0]?.name || '',
      province: '',
      city: '',
      group: w.groups[0] || '',
      due: '',
      desc: '',
      priority: '中',
      status: '规划中',
    },
  )
  const cities = getCities(form.province)
  function update(part: Partial<ProjectInput>) {
    setForm((prev) => ({ ...prev, ...part }))
  }
  async function save() {
    if (!form.name.trim() || !form.owner || !form.province || !form.city)
      return toast('请补全项目名称、负责人和客户所在地', true)
    const id = await commit(
      { type: 'project.save', id: project?.id, data: form },
      project ? '项目已更新' : '项目已创建',
    )
    if (id) {
      close()
      if (!project) go('/projects/' + id)
    }
  }
  return (
    <Modal title={project ? '编辑项目' : '新建项目'} close={close} save={save} record={project}>
      <Field label="项目名称" required>
        <input
          value={form.name}
          onChange={(e) => update({ name: e.target.value })}
          required
          maxLength={100}
          placeholder="请输入项目名称"
        />
      </Field>
      <Field label="项目负责人" required>
        <div className="owner-select">
          <span className="initial">{form.owner[0]}</span>
          <Choice
            required
            aria-label="项目负责人"
            value={form.owner}
            items={w.members.map((m) => m.name)}
            onChange={(owner) => update({ owner })}
          />
        </div>
      </Field>
      <div className="field">
        <span className="label">
          客户所在地<i> *</i>
        </span>
        <div className="place-pick">
          <Choice
            value={form.province}
            items={provinces}
            placeholder="选择省"
            required
            onChange={(province) => update({ province, city: '' })}
          />
          <Choice
            value={form.city}
            disabled={!form.province}
            required
            items={form.city && !cities.includes(form.city) ? [form.city, ...cities] : cities}
            placeholder="选择市"
            onChange={(city) => update({ city })}
          />
        </div>
      </div>
      <Field label="项目描述">
        <input
          placeholder="请填写项目描述"
          maxLength={5000}
          value={form.desc}
          onChange={(e) => update({ desc: e.target.value })}
        />
      </Field>
      <Field label="所属用户组">
        <div className={'owner-select' + (form.group ? ' has-group' : '')}>
          {form.group && <Group value={form.group} />}
          <Choice
            value={form.group}
            placeholder="请选择用户组"
            items={w.groups}
            onChange={(group) => update({ group })}
          />
        </div>
      </Field>
      <Field label="预期交付日">
        <input type="date" value={form.due} onChange={(e) => update({ due: e.target.value })} />
      </Field>
      {project && (
        <div className="form-grid">
          <Field label="项目状态">
            <Choice
              items={projectStates}
              value={form.status}
              onChange={(v) => update({ status: v as Project['status'] })}
            />
          </Field>
          <Field label="优先级">
            <Choice
              items={priorities}
              value={form.priority}
              onChange={(v) => update({ priority: v as Project['priority'] })}
            />
          </Field>
        </div>
      )}
    </Modal>
  )
}
function MilestoneForm({ project, item, close }: { project: Project; item?: Milestone; close: () => void }) {
  const { commit } = useWorkspace()
  const [form, setForm] = useState<MilestoneInput>(item || { name: '', date: project.due, desc: '' })
  async function save() {
    const id = await commit(
      { type: 'milestone.save', projectId: project.id, id: item?.id, data: form },
      '里程碑已保存',
    )
    if (id) close()
  }
  return (
    <Modal
      title={item ? '编辑里程碑' : '添加里程碑'}
      close={close}
      save={save}
      width={510}
      record={project.milestones.find((m) => m.id === item?.id)}
    >
      <Field label="里程碑标题" required>
        <input
          required
          maxLength={100}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="请输入里程碑标题"
        />
      </Field>
      <Field label="计划日期" required>
        <input
          type="date"
          required
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
        />
      </Field>
      <Field label="里程碑说明">
        <textarea maxLength={250} value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
      </Field>
    </Modal>
  )
}
function ProjectDetail({ project: p }: { project: Project }) {
  const { w, commit } = useWorkspace()
  const [edit, setEdit] = useState(false)
  const [analyze, setAnalyze] = useState(false)
  const [milestone, setMilestone] = useState<Milestone | 'new'>()
  const { params } = useRoute()
  const [costs, setCosts] = useState(false)
  const risks = projectRisks(p, w)
  const amounts = projectAmounts(w, p.id)
  const count = activeTasks(w).filter((t) => t.projectId === p.id).length
  const open = !p.archived && p.status !== '已完成'
  return (
    <>
      <PageTitle
        title={
          <>
            <span className={p.name.length > 20 ? 'long-heading' : undefined} title={p.name}>
              {p.name}
            </span>{' '}
            <Status value={p.status} /> <Badge color={risks ? 'orange' : ''}>{risks ? '有风险' : '正常'}</Badge>
          </>
        }
        sub={'项目编号　#' + p.code}
        back={listReturn(params.get('from'), '/projects')}
        actions={
          <>
            {!p.archived && <Button onClick={() => setEdit(true)}>编辑项目</Button>}
            <Button
              tone="primary"
              disabled={!assistantEnabled(w)}
              title={assistantEnabled(w) ? '基于工作区规则分析' : '本地助手已停用'}
              onClick={() => setAnalyze(true)}
            >
              AI 分析项目
            </Button>
          </>
        }
      />
      {p.archived && (
        <div className="callout">
          此项目已归档。
          <a className="link" href="#/archive">
            查看归档记录
          </a>
        </div>
      )}
      <div className="detail-grid project-detail">
        <div className="project-summary">
          <Panel
            title="项目概览"
            extra={
              <button className="more" aria-expanded={costs} onClick={() => setCosts(!costs)}>
                {costs ? '收起明细' : '费用明细'}
              </button>
            }
          >
            <div className="project-figures">
              {['预计总成本', '关联任务', '项目风险'].map((s, i) => (
                <div key={s}>
                  <span className={'overview-icon' + (i === 2 ? ' warning' : '')}>
                    <ClipboardMinus size={18} />
                  </span>
                  <div>
                    <small>{s}</small>
                    <b>{[money(amounts.expected, 2), count, risks][i]}</b>
                  </div>
                </div>
              ))}
            </div>
            {costs && (
              <div className="project-amounts">
                <small>预算上限合计　{money(amounts.budget, 2)}</small>
                <small>已结算　{money(amounts.paid, 2)}</small>
                {amounts.includesArchive && <small>含已归档任务的履约费用</small>}
              </div>
            )}
          </Panel>
          <Panel
            title="项目基本信息"
            extra={
              !p.archived && (
                <Button size="sm" onClick={() => setEdit(true)}>
                  编辑
                </Button>
              )
            }
          >
            <Info
              rows={[
                ['项目名称', p.name],
                [
                  '项目负责人',
                  <span>
                    <Avatar size={22} />　{p.owner}
                  </span>,
                ],
                ['所属用户组', p.group ? <Group value={p.group} /> : null],
                ['优先级', <span className={p.priority === '高' ? 'red-text' : ''}>{p.priority}</span>],
                ['预期交付日', when(p.due)],
                [
                  '客户所在地',
                  p.province === p.city || p.province === p.city + '市' ? p.province : p.province + ' ' + p.city,
                ],
                ['项目描述', p.desc],
              ]}
            />
          </Panel>
        </div>
        <Panel
          title="项目里程碑"
          extra={
            open && (
              <Button size="sm" onClick={() => setMilestone('new')}>
                <Plus size={14} />
                添加
              </Button>
            )
          }
        >
          {!p.milestones.length && <Empty>暂无里程碑</Empty>}
          {p.milestones
            .slice()
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((m) => (
              <div key={m.id} className={'milestone' + (m.done ? ' complete' : '')}>
                <i />
                <div>
                  <strong>{m.name}</strong>
                  <time>{when(m.date)}</time>
                  <small>{m.desc}</small>
                </div>
                {open ? (
                  <div className="row-actions">
                    {!m.done && (
                      <Button size="xs" onClick={() => setMilestone(m)}>
                        编辑
                      </Button>
                    )}
                    <Button
                      size="xs"
                      title={m.done ? '重新打开里程碑' : '标记完成'}
                      className={m.done ? 'completed' : ''}
                      onClick={() =>
                        void commit(
                          { type: 'milestone.toggle', projectId: p.id, id: m.id },
                          m.done ? '里程碑已重新打开' : '里程碑已完成',
                        )
                      }
                    >
                      {m.done ? '已完成' : '完成'}
                    </Button>
                  </div>
                ) : (
                  <small>{m.done ? '已完成' : '未完成'}</small>
                )}
              </div>
            ))}
        </Panel>
        <div className="full">
          <TaskList project={p} />
        </div>
      </div>
      {edit && <ProjectForm project={p} close={() => setEdit(false)} />}
      {milestone && (
        <MilestoneForm
          project={p}
          item={milestone === 'new' ? undefined : milestone}
          close={() => setMilestone(undefined)}
        />
      )}
      {analyze && (
        <Modal title="AI 分析项目" close={() => setAnalyze(false)}>
          <p className="explain">{analyzeProject(w, p)}</p>
          <small>按项目、任务和里程碑记录统计。</small>
        </Modal>
      )}
    </>
  )
}
export function Projects() {
  const { w } = useWorkspace()
  const { params, id } = useRoute()
  const [edit, setEdit] = useState(params.has('new'))
  const { update, routeFor } = useListRoute()
  const q = params.get('q') || ''
  const tab = params.get('tab') || '全部项目'
  const owner = params.get('owner') || ''
  const board = params.get('view') === 'board'
  const setTab = (value: string) => update({ tab: value === '全部项目' ? '' : value })
  const [archive, setArchive] = useState<Project>()
  const project = w.projects.find((p) => p.id === id)
  if (project) return <ProjectDetail project={project} />
  if (id)
    return (
      <Empty
        action={
          <a href="#/projects" className="link">
            返回项目管理
          </a>
        }
      >
        找不到此项目
      </Empty>
    )
  const all = w.projects.filter((p) => !p.archived)
  const tasks = activeTasks(w)
  const items = all.filter(
    (p) =>
      (tab === '全部项目' || p.status === tab) &&
      (!owner || owner === p.owner) &&
      (p.name + ' ' + p.code).toLowerCase().includes(q.toLowerCase().trim()),
  )
  const count = (state: string) => all.filter((p) => p.status === state).length
  const close = () => {
    setEdit(false)
    if (params.has('new')) go('/projects', true)
  }
  return (
    <>
      <PageTitle
        title="项目管理"
        sub="跟踪项目交付、风险与预算执行，推进里程碑与验收"
        actions={<AddButton onClick={() => setEdit(true)}>新建项目</AddButton>}
      />
      <Stats
        items={[
          {
            label: '项目总数',
            value: all.length,
            icon: <ClipboardMinus size={18} />,
            onClick: () => setTab('全部项目'),
          },
          {
            label: '进行中',
            value: count('进行中'),
            icon: <ClipboardCheck size={18} />,
            onClick: () => setTab('进行中'),
          },
          {
            label: '规划中',
            value: count('规划中'),
            icon: <UserRoundPlus size={18} />,
            onClick: () => setTab('规划中'),
          },
          {
            label: '已完成',
            value: count('已完成'),
            icon: <ShieldCheck size={18} />,
            onClick: () => setTab('已完成'),
          },
        ]}
      />
      <Panel title="项目列表" className="list-panel">
        <div className="tools">
          <Tabs tabs={['全部项目', ...projectStates]} value={tab} onChange={setTab} />
          <div className="filters">
            <SearchBox value={q} onChange={(q) => update({ q })} placeholder="搜索项目名称/编号" />
            <Choice
              placeholder="全部负责人"
              value={owner}
              onChange={(owner) => update({ owner })}
              items={w.members.map((m) => m.name)}
            />
            <SwitchView board={board} onChange={(show) => update({ view: show ? 'board' : '' })} />
          </div>
        </div>
        {board ? (
          <div className="board">
            {projectStates.map((status) => (
              <section className="lane" key={status}>
                <header>
                  {status}
                  <span>{items.filter((p) => p.status === status).length}</span>
                </header>
                {items
                  .filter((p) => p.status === status)
                  .map((p) => (
                    <a
                      key={p.id}
                      className="kanban-card project-kanban"
                      href={'#' + routeFor('/projects/' + p.id)}
                    >
                      <Group value={p.group} />
                      <strong>{p.name}</strong>
                      <small>
                        {p.owner} · {when(p.due)}
                      </small>
                      <span className="progress-bar">
                        <i style={{ width: projectProgress(p, tasks) + '%' }} />
                      </span>
                      <small>进度 {projectProgress(p, tasks)}%</small>
                    </a>
                  ))}
              </section>
            ))}
          </div>
        ) : (
          <Table
            headers={['项目编号', '项目名称', '状态', '所属用户组', '任务数', '风险', '进度', '负责人', '操作']}
            kind="project-table"
            rows={items.map((p) => {
              const risk = projectRisks(p, w)
              const target = routeFor('/projects/' + p.id)
              return {
                id: p.id,
                target,
                cells: [
                  p.code,
                  <a className="project-name" href={'#' + target}>
                    {p.name}
                  </a>,
                  <Status value={p.status} />,
                  <Group value={p.group} />,
                  tasks.filter((t) => t.projectId === p.id).length,
                  <Badge color={risk ? 'orange' : ''}>{risk ? '有风险' : '正常'}</Badge>,
                  projectProgress(p, tasks) + '%',
                  p.owner,
                  <div className="row-actions">
                    <a className="link" href={'#' + target}>
                      详情
                    </a>
                    <button className="link" onClick={() => setArchive(p)}>
                      归档
                    </button>
                  </div>,
                ],
              }
            })}
          />
        )}
      </Panel>
      {edit && <ProjectForm close={close} />}
      {archive && <Archive entity="project" item={archive} close={() => setArchive(undefined)} />}
    </>
  )
}

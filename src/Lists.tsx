import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardMinus,
  Ellipsis,
  ShieldCheck,
  UserRoundPlus,
} from 'lucide-react'
import type { Task, Project } from '../domain/model.ts'
import { calendarWeek, day, metrics, money, riskFor } from '../domain/helpers.ts'
import { go, useRoute, useWorkspace } from './workspace'
import {
  AddButton,
  Avatar,
  Badge,
  Button,
  Choice,
  Confirm,
  Empty,
  Group,
  PageTitle,
  Panel,
  SearchBox,
  Stats,
  Status,
  SwitchView,
  Tabs,
} from './ui'

export type Row = { id: string; cells: ReactNode[]; target?: string; click?: () => void }
export function Table({
  headers,
  rows,
  pageSize = 10,
  kind = '',
}: {
  headers: string[]
  rows: Row[]
  pageSize?: number
  kind?: string
}) {
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pageCount - 1)
  const signature = rows.map((r) => r.id).join('/')
  useEffect(() => setPage(0), [signature])
  return (
    <>
      <div className={'table-wrap ' + kind}>
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th scope="col" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * pageSize, (current + 1) * pageSize).map((row) => (
              <tr
                key={row.id}
                className={row.click || row.target ? 'clickable' : ''}
                onClick={(e) => {
                  if ((e.target as Element).closest('button,a,input,select') || window.getSelection()?.toString())
                    return
                  if (row.click) row.click()
                  else if (row.target) go(row.target)
                }}
              >
                {headers.map((header, i) => (
                  <td key={header} data-label={header}>
                    {row.cells[i] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty />}
      </div>
      {rows.length > pageSize && (
        <div className="pager">
          <span>共 {rows.length} 条</span>
          <button aria-label="上一页" disabled={!current} onClick={() => setPage(current - 1)}>
            <ChevronLeft size={16} />
          </button>
          {Array.from({ length: pageCount }, (_, i) => (
            <button className={current === i ? 'on' : ''} key={i} onClick={() => setPage(i)}>
              {i + 1}
            </button>
          ))}
          <button aria-label="下一页" disabled={current === pageCount - 1} onClick={() => setPage(current + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  )
}
export function Archive({
  item,
  entity,
  close,
}: {
  item: Task | Project
  entity: 'task' | 'project'
  close: () => void
}) {
  const { commit } = useWorkspace()
  const title = entity === 'task' ? '任务' : '项目'
  return (
    <Confirm
      title={'归档' + title}
      close={close}
      submit="确认归档"
      confirm={async () => {
        if ((await commit({ type: 'archive', entity, id: item.id, archived: true }, title + '已归档')) !== null)
          close()
      }}
    >
      归档后，「{item.name || '未命名草稿'}」会从{title}列表隐藏，可在企业菜单的「归档记录」中恢复。
      {entity === 'project' ? '关联任务仍可在任务中心查看。' : '财务中心仍保留相关金额和流水。'}
    </Confirm>
  )
}
const boardTitles = ['规划中', '未开始', '进行中', '已完成']
function column(t: Task) {
  return t.state === '草稿' ? 0 : t.state === '招募中' ? 1 : t.state === '已完成' ? 3 : 2
}
function TaskBoard({ items, archive }: { items: Task[]; archive: (t: Task) => void }) {
  const { w } = useWorkspace()
  const [menu, setMenu] = useState('')
  return (
    <div className="board">
      {boardTitles.map((title, index) => {
        const cards = items.filter((t) => column(t) === index)
        return (
          <section className="lane" key={title}>
            <header>
              {title}
              <span>{cards.length}</span>
            </header>
            {cards.map((t) => {
              const project = w.projects.find((p) => p.id === t.projectId)
              const edit = t.state === '草稿' || t.state === '招募中' || t.state === '进行中'
              const target = t.state === '草稿' ? '/publish/' + t.id : '/tasks/' + t.id
              return (
                <article className="kanban-card" key={t.id}>
                  <div className="section-head">
                    <Group value={t.group} />
                    <button aria-label={t.name + '的操作'} onClick={() => setMenu(menu === t.id ? '' : t.id)}>
                      <Ellipsis size={19} />
                    </button>
                  </div>
                  {menu === t.id && (
                    <>
                      <button className="menu-underlay" aria-label="关闭操作" onClick={() => setMenu('')} />
                      <div className="card-menu">
                        <a href={'#' + target}>查看详情</a>
                        {edit && <a href={'#/publish/' + t.id}>编辑</a>}
                        <button
                          onClick={() => {
                            setMenu('')
                            archive(t)
                          }}
                        >
                          归档
                        </button>
                      </div>
                    </>
                  )}
                  <a href={'#' + target}>
                    <strong className="clip" title={t.name}>
                      {t.name || '未命名草稿'}
                    </strong>
                    <small className="clip">
                      {project?.name || '独立任务'} · {t.code}
                    </small>
                    <div className="board-progress">
                      <small>进度</small>
                      <small>
                        {t.done}/{t.points.length}
                      </small>
                    </div>
                    <div className="segments">
                      {(t.points.length ? t.points : [null]).map((_, i) => (
                        <i className={i < t.done ? 'done' : ''} key={i} />
                      ))}
                    </div>
                    <div className="board-people">
                      {[...t.assigned, ...t.applicants].slice(0, 4).map((id) => {
                        const worker = w.workers.find((p) => p.id === id)
                        return <Avatar index={worker?.avatar} alt={worker?.name} size={22} key={id} />
                      })}
                      <small>{t.state}</small>
                    </div>
                  </a>
                </article>
              )
            })}
            {!cards.length && <div className="lane-empty">暂无任务</div>}
          </section>
        )
      })}
    </div>
  )
}
export function TaskList({ project }: { project?: Project }) {
  const { w } = useWorkspace()
  const { params, href } = useRoute()
  const [tab, setTab] = useState(params.get('tab') || '全部任务')
  const filter = params.has('late')
    ? '逾期任务'
    : params.has('review')
      ? '待审核报名'
      : params.has('week')
        ? '本周待交付'
        : ''
  const [extra, setExtra] = useState(filter)
  const week = calendarWeek()
  const [board, setBoard] = useState(false)
  const [q, setQ] = useState('')
  const [risk, setRisk] = useState('')
  const [archive, setArchive] = useState<Task>()
  useEffect(() => {
    setTab(params.get('tab') || '全部任务')
    setExtra(filter)
  }, [href])
  const all = w.tasks.filter((t) => !t.archived && (!project || t.projectId === project.id))
  const items = all.filter((t) => {
    if (tab !== '全部任务' && t.state !== tab) return false
    if (extra === '待审核报名' && !t.applicants.length) return false
    if (extra === '逾期任务' && (t.state !== '进行中' || t.due >= day())) return false
    if (extra === '本周待交付' && (t.state !== '进行中' || !week.includes(t.due))) return false
    if (risk && riskFor(t) !== risk) return false
    return (t.name + ' ' + t.desc + ' ' + t.code).toLowerCase().includes(q.trim().toLowerCase())
  })
  const tabs = ['全部任务', '招募中', '进行中', '验收中', '待付款', '已完成']
  if (all.some((t) => t.state === '草稿')) tabs.push('草稿')
  const selectTab = (v: string) => {
    setExtra('')
    setTab(v)
    if (!project) go('/tasks' + (v === '全部任务' ? '' : '?tab=' + encodeURIComponent(v)), true)
  }
  return (
    <Panel
      className="list-panel"
      title={project ? '关联任务' : '任务列表'}
      extra={
        project && !project.archived && project.status !== '已完成' ? (
          <Button size="sm" onClick={() => go('/publish?project=' + project.id)}>
            + 新建任务
          </Button>
        ) : null
      }
    >
      <div className="tools">
        <Tabs tabs={tabs} value={tab} onChange={selectTab} />
        <div className="filters">
          <SearchBox value={q} onChange={setQ} placeholder="搜索任务标题 / 描述" />
          <Choice value={risk} onChange={setRisk} placeholder="全部风险" items={['低', '中', '高']} />
          <SwitchView board={board} onChange={setBoard} />
        </div>
      </div>
      {extra && (
        <div className="filter-info">
          {extra} · {items.length} 条
          <button className="link" onClick={() => selectTab('全部任务')}>
            清除筛选
          </button>
        </div>
      )}
      {board ? (
        <TaskBoard items={items} archive={setArchive} />
      ) : (
        <Table
          kind="task-table"
          headers={['任务', '角色', '预算', '任务承接人', '所属用户组', '任务发布人', '状态', '风险', '操作']}
          rows={items.map((t) => {
            const name = t.name || '未命名草稿'
            const linked = w.projects.find((p) => p.id === t.projectId)
            const target = t.state === '草稿' ? '/publish/' + t.id : '/tasks/' + t.id
            const edit = ['草稿', '招募中', '进行中'].includes(t.state)
            const people = t.assigned.map((id) => w.workers.find((worker) => worker.id === id)?.name).join('、')
            return {
              id: t.id,
              target,
              cells: [
                <a href={'#' + target} className="title-cell" title={name}>
                  <strong className="clip">{name}</strong>
                  <small className="clip">
                    {linked?.name || '独立任务'} · {t.code}
                  </small>
                </a>,
                w.roles.find((r) => r.id === t.roleId)?.name,
                money(t.budget),
                people || '待指派',
                <Group value={t.group} />,
                t.creator,
                <Status value={t.state} />,
                <Badge color={riskFor(t) === '高' ? 'red' : riskFor(t) === '中' ? 'orange' : ''}>
                  {riskFor(t)}
                </Badge>,
                <div className="row-actions">
                  <a className="link" href={edit ? '#/publish/' + t.id : '#' + target}>
                    {edit ? '编辑' : '详情'}
                  </a>
                  <button className="link" onClick={() => setArchive(t)}>
                    归档
                  </button>
                </div>,
              ],
            }
          })}
        />
      )}
      {archive && <Archive item={archive} close={() => setArchive(undefined)} entity="task" />}
    </Panel>
  )
}
export function TaskCenter() {
  const { w } = useWorkspace()
  const m = metrics(w)
  return (
    <>
      <PageTitle
        title="任务中心"
        sub="统一查看任务招募、零工履约、资金托管与 AI 能力状态。"
        actions={<AddButton onClick={() => go('/publish')}>发布任务</AddButton>}
      />
      <Stats
        items={[
          {
            label: '进行中的任务',
            value: m.working,
            icon: <ClipboardMinus size={18} />,
            onClick: () => go('/tasks?tab=进行中'),
          },
          {
            label: '待审批报名',
            value: m.review,
            icon: <ClipboardCheck size={18} />,
            onClick: () => go('/tasks?tab=招募中&review=1'),
          },
          {
            label: '可邀约的零工',
            value: m.available,
            icon: <UserRoundPlus size={18} />,
            onClick: () => go('/workers'),
          },
          {
            label: '托管资金',
            value: money(m.escrow, 2),
            icon: <ShieldCheck size={18} />,
            onClick: () => go('/finance'),
          },
        ]}
      />
      <TaskList />
    </>
  )
}
export function ArchiveList() {
  const { w, commit } = useWorkspace()
  const [tab, setTab] = useState('任务')
  const isTask = tab === '任务'
  const items = (isTask ? w.tasks : w.projects).filter((t) => t.archived)
  return (
    <>
      <PageTitle title="归档记录" back="/" sub="已归档的任务和项目可随时恢复。" />
      <Panel>
        <div className="tools">
          <Tabs value={tab} onChange={setTab} tabs={['任务', '项目']} />
        </div>
        <Table
          headers={['编号', '名称', '状态', '操作']}
          rows={items.map((t) => ({
            id: t.id,
            cells: [
              t.code,
              t.name || '未命名草稿',
              'state' in t ? t.state : t.status,
              <Button
                size="xs"
                onClick={() =>
                  void commit(
                    { type: 'archive', id: t.id, entity: isTask ? 'task' : 'project', archived: false },
                    '已恢复至' + tab + '列表',
                  )
                }
              >
                恢复
              </Button>,
            ],
          }))}
        />
      </Panel>
    </>
  )
}

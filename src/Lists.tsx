import { useEffect, useState, useRef } from 'react'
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
import { go, useListRoute, useWorkspace } from './workspace'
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
  const [localPage, setLocalPage] = useState(0)
  const { params, update } = useListRoute()
  const retain = kind === 'task-table' || kind === 'project-table'
  const requested = Number(params.get('page'))
  const page = retain ? (Number.isSafeInteger(requested) && requested > 0 ? requested - 1 : 0) : localPage
  const setPage = (index: number) =>
    retain ? update({ page: index ? String(index + 1) : '' }) : setLocalPage(index)
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pageCount - 1)
  const signature = rows.map((r) => r.id).join('/')
  useEffect(() => setLocalPage(0), [signature])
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
          {Array.from({ length: pageCount }, (_, i) => i)
            .filter((i) => !i || i === pageCount - 1 || Math.abs(current - i) < 3)
            .map((i, j, visible) => (
              <span className="page-unit" key={i}>
                {j > 0 && i > visible[j - 1] + 1 && <span>…</span>}
                <button
                  className={current === i ? 'on' : ''}
                  aria-current={current === i ? 'page' : undefined}
                  onClick={() => setPage(i)}
                >
                  {i + 1}
                </button>
              </span>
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
  const { routeFor, params, update } = useListRoute()
  const [menu, setMenu] = useState('')
  const lanes = boardTitles.map((_, i) => items.filter((t) => column(t) === i))
  const requested = params.get('lane') || ''
  const selected = /^[0-3]$/.test(requested)
    ? Number(requested)
    : Math.max(
        0,
        lanes.findIndex((rows) => rows.length > 0),
      )
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const chooseLane = (next: number) => {
    if (next < 0 || next >= lanes.length || next === selected) return
    update({ lane: String(next) })
    setMenu('')
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu('')
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [])
  return (
    <>
      <div className="board-switch" role="group" aria-label="切换看板列">
        {boardTitles.map((title, i) => (
          <button
            type="button"
            key={title}
            onClick={() => chooseLane(i)}
            onPointerUp={(e) => {
              // A touch immediately after swiping can finish without a synthetic click.
              if (e.pointerType !== 'touch' || !e.isPrimary) return
              const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
              if (e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom) chooseLane(i)
            }}
            aria-pressed={selected === i}
            aria-label={title + '，' + lanes[i].length + ' 项任务'}
          >
            {title}
            <b>{lanes[i].length}</b>
          </button>
        ))}
      </div>
      <div
        className="board"
        onTouchStart={(event) => {
          const touch = event.touches[0]
          swipe.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
        }}
        onTouchCancel={() => {
          swipe.current = null
        }}
        onTouchEnd={(event) => {
          const start = swipe.current
          swipe.current = null
          if (!start || event.touches.length || menu || !window.matchMedia('(max-width: 520px)').matches) return
          const end = event.changedTouches[0]
          const dx = end.clientX - start.x
          if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(end.clientY - start.y) * 2)
            chooseLane(selected + (dx < 0 ? 1 : -1))
        }}
      >
        {boardTitles.map((title, index) => {
          const cards = lanes[index]
          return (
            <section className="lane" key={title} data-selected={selected === index} aria-label={title}>
              <header>
                {title}
                <span>{cards.length}</span>
              </header>
              {cards.map((t) => {
                const project = w.projects.find((p) => p.id === t.projectId)
                const edit = t.state === '草稿' || t.state === '招募中' || t.state === '进行中'
                const target = routeFor(t.state === '草稿' ? '/publish/' + t.id : '/tasks/' + t.id)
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
                          {edit && <a href={'#' + routeFor('/publish/' + t.id)}>编辑</a>}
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
    </>
  )
}
export function TaskList({ project }: { project?: Project }) {
  const { w } = useWorkspace()
  const { params, update, routeFor } = useListRoute()
  const tab = params.get('tab') || '全部任务'
  const filter = params.has('late')
    ? '逾期任务'
    : params.has('review')
      ? '待审核报名'
      : params.has('week')
        ? '本周待交付'
        : ''
  const extra = filter
  const week = calendarWeek()
  const board = params.get('view') === 'board'
  const q = params.get('q') || ''
  const risk = params.get('risk') || ''
  const [archive, setArchive] = useState<Task>()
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
  const selectTab = (v: string) =>
    update({ tab: v === '全部任务' ? '' : v, late: '', review: '', week: '', lane: '' })
  return (
    <Panel
      className="list-panel"
      title={project ? '关联任务' : '任务列表'}
      extra={
        project && !project.archived && project.status !== '已完成' ? (
          <Button
            size="sm"
            onClick={() =>
              go('/publish?project=' + project.id + '&from=' + encodeURIComponent(location.hash.slice(1)))
            }
          >
            + 新建任务
          </Button>
        ) : null
      }
    >
      <div className="tools">
        <Tabs tabs={tabs} value={tab} onChange={selectTab} />
        <div className="filters">
          <SearchBox value={q} onChange={(q) => update({ q, lane: '' })} placeholder="搜索任务标题 / 描述" />
          <Choice
            value={risk}
            onChange={(risk) => update({ risk, lane: '' })}
            placeholder="全部风险"
            items={['低', '中', '高']}
          />
          <SwitchView
            board={board}
            onChange={(show) => update({ view: show ? 'board' : '', page: '', lane: '' })}
          />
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
            const target = routeFor(t.state === '草稿' ? '/publish/' + t.id : '/tasks/' + t.id)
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
                  <a className="link" href={edit ? '#' + routeFor('/publish/' + t.id) : '#' + target}>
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
  const { w, viewer } = useWorkspace()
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
            onClick: () => go(viewer.role === '企业管理员' ? '/finance' : '/tasks?tab=待付款'),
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

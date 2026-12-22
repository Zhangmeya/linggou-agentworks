import { Fragment, useEffect, useState, type CSSProperties } from 'react'
import { ArrowRight, ChevronDown, Plus } from 'lucide-react'
import { categories, pointTypes } from '../domain/constants.ts'
import type { Point, Template, TemplateInput } from '../domain/model.ts'
import { newPoint, checkPoints } from '../domain/helpers.ts'
import { go, useRoute, useWorkspace } from './workspace'
import { AddButton, Button, Choice, Empty, Field, PageTitle, Panel, SearchBox, Tabs } from './ui'

type PointsProps = {
  points: Point[]
  change?: (points: Point[]) => void
  locked?: number
  start?: string
  due?: string
}
export function Points({ points, change, locked = 0, start, due }: PointsProps) {
  const [collapsed, setCollapsed] = useState<number[]>(() =>
    points
      .map((_, i) => i)
      .filter((i) => i !== (change ? Math.min(locked, points.length - 1) : Math.min(1, points.length - 1))),
  )
  function patch(i: number, part: Partial<Point>) {
    change?.(points.map((p, j) => (i === j ? { ...p, ...part } : p)))
  }
  const toggle = (i: number) => setCollapsed((c) => (c.includes(i) ? c.filter((k) => k !== i) : [...c, i]))
  return (
    <div className="points">
      {points.map((p, i) => {
        const disabled = !change || i < locked
        const hidden = collapsed.includes(i)
        return (
          <article key={i} className={'point-box' + (hidden ? ' collapsed' : '')}>
            <div className="point-head">
              <button type="button" className="point-toggle" onClick={() => toggle(i)} aria-expanded={!hidden}>
                <span className="point-number">{i + 1}</span>检查点{hidden && p.name ? ' · ' + p.name : ''}
              </button>
              {change && !disabled && (
                <button
                  type="button"
                  onClick={() => {
                    change(points.filter((_, j) => i !== j))
                    setCollapsed((c) => c.filter((n) => n !== i).map((n) => (n > i ? n - 1 : n)))
                  }}
                >
                  删除
                </button>
              )}
              {i < locked && <small>已确认</small>}
              <button
                type="button"
                aria-label={hidden ? '展开检查点' : '收起检查点'}
                className="fold"
                onClick={() => toggle(i)}
              >
                <ChevronDown size={18} />
              </button>
            </div>
            {!hidden && (
              <div className="form-grid">
                <Field label="检查点名称">
                  <input
                    disabled={disabled}
                    maxLength={250}
                    value={p.name}
                    placeholder="请输入检查点名称"
                    onChange={(e) => patch(i, { name: e.target.value })}
                  />
                </Field>
                <Field label="检查点类型">
                  <Choice
                    disabled={disabled}
                    items={pointTypes}
                    value={p.type}
                    onChange={(v) => patch(i, { type: v as Point['type'] })}
                  />
                </Field>
                <div className="field">
                  <span className="label">检查进度百分比</span>
                  <div className="percent">
                    <input
                      type="range"
                      style={{ '--progress': p.percent + '%' } as CSSProperties}
                      disabled={disabled}
                      aria-label="进度滑块"
                      min="0"
                      max="100"
                      value={p.percent}
                      onChange={(e) => patch(i, { percent: Number(e.target.value) })}
                    />
                    <div>
                      <input
                        type="number"
                        disabled={disabled}
                        aria-label="检查进度百分比"
                        min="0"
                        max="100"
                        value={p.percent}
                        onChange={(e) =>
                          patch(i, { percent: Math.min(100, Math.max(0, Math.round(Number(e.target.value)))) })
                        }
                      />
                      %
                    </div>
                  </div>
                </div>
                <Field label="计划日期">
                  <input
                    disabled={disabled}
                    type="date"
                    min={start}
                    max={due}
                    value={p.date}
                    onChange={(e) => patch(i, { date: e.target.value })}
                  />
                </Field>
                <Field label="交付物描述">
                  <input
                    maxLength={250}
                    disabled={disabled}
                    value={p.deliverable}
                    placeholder="请输入交付物描述"
                    onChange={(e) => patch(i, { deliverable: e.target.value })}
                  />
                </Field>
                <Field label="交付物格式">
                  <input
                    maxLength={250}
                    disabled={disabled}
                    value={p.format}
                    placeholder="jpg/png/pdf"
                    onChange={(e) => patch(i, { format: e.target.value })}
                  />
                </Field>
                <Field label="交付说明">
                  <input
                    maxLength={5000}
                    disabled={disabled}
                    value={p.description}
                    placeholder="请填写交付说明"
                    onChange={(e) => patch(i, { description: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </article>
        )
      })}
      {change && (
        <Button
          disabled={points.length >= 50}
          onClick={() => {
            const last = points.at(-1)
            change([...points, { ...newPoint(), percent: last ? Math.min(100, last.percent + 25) : 50 }])
            setCollapsed(points.map((_, i) => i))
          }}
        >
          <Plus size={15} />
          添加检查点
        </Button>
      )}
    </div>
  )
}
export function TemplateLabels({ template: t }: { template: Template }) {
  return (
    <span className="template-labels">
      <i className={t.own ? 'own' : ''}>{t.own ? '我的' : '模板库'}</i>
      <i className={t.category === '开发' ? 'dev' : t.category === '视频' ? 'video' : 'design'}>{t.category}</i>
    </span>
  )
}
function copyName(templates: Template[], source: string) {
  const base = source.slice(0, 85) + ' - 副本'
  let name = base,
    index = 2
  while (templates.some((t) => t.name === name)) name = base + ' ' + index++
  return name
}
export function TemplateEditor({
  template,
  editing,
  close,
  saved,
  select,
}: {
  template?: Template
  editing: boolean
  close: () => void
  saved?: (item: Template) => void
  select?: (item: Template) => void
}) {
  const { w, commit, toast, busy } = useWorkspace()
  const [draft, setData] = useState<TemplateInput>(() =>
    template
      ? { ...template, points: template.points.map((p) => ({ ...p })) }
      : { name: '', category: '设计', points: [newPoint()] },
  )
  const [edit, setEdit] = useState(editing)
  const active = template ? w.templates.find((t) => t.id === template.id) : undefined
  const [source, setSource] = useState(template)
  const data = !edit && active ? active : draft
  const changed = edit && !!source && JSON.stringify(source) !== JSON.stringify(active)
  const creating = !template
  const copy = template && !template.own
  useEffect(() => {
    document.getElementById('workspace')?.scrollTo(0, 0)
  }, [])
  async function save() {
    if (changed) return toast('模板已更新，请先核对最新内容', true)
    if (!data.name.trim()) return toast('请填写模板名称', true)
    const issue = checkPoints(data.points)
    if (issue) return toast(issue, true)
    if (w.templates.some((t) => t.own && t.name === data.name.trim() && t.id !== template?.id))
      return toast('我的模板中已有同名模板，请修改名称', true)
    const id = await commit(
      { type: 'template.save', id: copy ? undefined : template?.id, data },
      '检查点模板已保存',
    )
    if (id) {
      setEdit(false)
      if (saved) saved({ ...data, id, own: true })
      else go('/templates/' + id, true)
    }
  }
  const editAction = () => {
    if (!active) return toast('模板已不可用，请返回模板库', true)
    setSource(active)
    setData(copy ? { ...active, name: copyName(w.templates, active.name) } : active)
    setEdit(true)
  }
  return (
    <div className="constrained">
      <PageTitle
        title={edit ? (creating ? '新增检查点模板' : '编辑检查点模板') : data.name}
        sub={edit ? '按交付顺序配置检查点，发布任务时可直接选用。' : undefined}
        back={close}
        actions={
          !edit && (
            <>
              <Button tone={select ? 'default' : 'primary'} onClick={editAction}>
                {copy ? '复制并编辑' : '编辑模板'}
              </Button>
              {select && active && (
                <Button tone="primary" onClick={() => select(active)}>
                  选用模板
                </Button>
              )}
            </>
          )
        }
      />
      <Panel className="form-panel">
        {changed && (
          <div className="form-error" role="alert">
            模板已在其他页面更新，当前输入已保留。
            {active && (
              <button className="link" onClick={editAction}>
                放弃本页修改并加载最新内容
              </button>
            )}
          </div>
        )}
        <h2>模板信息</h2>
        <div className="form-grid">
          <Field label="模板名称" required>
            <input
              maxLength={100}
              value={data.name}
              disabled={!edit}
              placeholder="如：网站设计/小程序设计/宣传视频制作"
              onChange={(e) => setData({ ...data, name: e.target.value })}
            />
          </Field>
          <Field label="模板分类" required>
            <Choice
              value={data.category}
              disabled={!edit}
              options={categories.map((c) => [c, c + '类'])}
              onChange={(v) => setData({ ...data, category: v as Template['category'] })}
            />
          </Field>
        </div>
        <h2>检查点</h2>
        <Points
          key={String(edit) + JSON.stringify(edit ? source : active)}
          points={data.points}
          change={edit ? (points) => setData({ ...data, points }) : undefined}
        />
      </Panel>
      {edit && (
        <footer className="form-footer">
          <Button onClick={close}>取消</Button>
          <Button tone="primary" disabled={busy || changed} onClick={() => void save()}>
            保存模板
          </Button>
        </footer>
      )}
    </div>
  )
}
export function TemplateLibrary({
  select,
  open,
  create,
  back,
}: { select?: (t: Template) => void; open?: (t: Template) => void; create?: () => void; back?: () => void } = {}) {
  const { w, commit } = useWorkspace()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('全部')
  const { id, part } = useRoute()
  if (id && !select) {
    const t = w.templates.find((item) => item.id === id)
    if (!t && id !== 'new') return <Empty>模板不存在</Empty>
    return (
      <TemplateEditor
        template={t}
        editing={!t || part === 'edit'}
        close={() => go('/templates')}
        saved={(item) => go('/templates/' + item.id, true)}
      />
    )
  }
  const items = w.templates.filter(
    (t) =>
      (tab === '全部' || t.own === (tab === '我的模板')) && t.name.toLowerCase().includes(q.trim().toLowerCase()),
  )
  async function copy(t: Template) {
    const name = copyName(w.templates, t.name)
    if (await commit({ type: 'template.save', data: { ...t, name } }, '已复制到我的模板')) {
      setTab('我的模板')
      setQ('')
    }
  }
  return (
    <>
      <PageTitle
        title="检查点模板"
        sub="检查点验收模板库 · 发布任务时一键选用，用于里程碑验收"
        back={back}
        actions={<AddButton onClick={create || (() => go('/templates/new'))}>新增检查点模板</AddButton>}
      />
      <Panel title="模板列表" className="list-panel">
        <div className="tools">
          <Tabs tabs={['全部', '我的模板', '模板库']} onChange={setTab} value={tab} />
          <SearchBox value={q} onChange={setQ} placeholder="搜索模板名称" />
        </div>
        <div className="templates">
          {items.map((t) => (
            <article key={t.id}>
              <div className="template-body">
                <TemplateLabels template={t} />
                <h2>{t.name}</h2>
                <div className="mini-flow">
                  {t.points.map((p, i) => (
                    <Fragment key={i}>
                      {i > 0 && <ArrowRight size={14} />}
                      <span>{p.name}</span>
                    </Fragment>
                  ))}
                </div>
              </div>
              <footer>
                <Button size="xs" onClick={() => (open ? open(t) : go('/templates/' + t.id))}>
                  查看详情
                </Button>
                {select ? (
                  <Button tone="primary" size="xs" onClick={() => select(t)}>
                    选用
                  </Button>
                ) : (
                  <Button size="xs" onClick={() => void copy(t)}>
                    复制
                  </Button>
                )}
              </footer>
            </article>
          ))}
        </div>
        {!items.length && <Empty />}
      </Panel>
    </>
  )
}

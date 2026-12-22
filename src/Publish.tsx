import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUp, Plus } from 'lucide-react'
import type { Task, TaskInput, RoleInput, Template } from '../domain/model.ts'
import { modes, priorities, stations } from '../domain/constants.ts'
import {
  emptyTask,
  money,
  newPoint,
  settlement,
  splitBudget,
  useTemplate,
  validateTask,
} from '../domain/helpers.ts'
import { go, useRoute, useWorkspace, listReturn } from './workspace'
import { Button, Choice, Confirm, Field, Files, PageTitle, RoleAvatar, Skills } from './ui'
import { RoleForm } from './Roles'
import { Points, TemplateEditor, TemplateLabels, TemplateLibrary } from './Templates'

const titles = ['任务基本信息', '角色配置', '执行检查点配置']
const scrollTop = () => document.getElementById('workspace')?.scrollTo(0, 0)
function taskFields(task: Task): TaskInput {
  // Avoid putting logs, applicants or other records into the unfinished editor.
  const keys = Object.keys(emptyTask()) as (keyof TaskInput)[]
  return Object.fromEntries(keys.map((key) => [key, task[key]])) as TaskInput
}
function restore(key: string) {
  try {
    const data = sessionStorage.getItem(key)
    if (!data) return
    const saved = JSON.parse(data) as { form: TaskInput; step: number; mode: 'pick' | 'custom'; base: string }
    const { form, step, mode, base } = saved
    // Preserve incomplete drafts. Ignore incompatible cache entries before rendering fields.
    const matches = (value: unknown, example: object) =>
      typeof value === 'object' &&
      !!value &&
      Object.entries(example).every(([k, v]) => {
        const given = (value as Record<string, unknown>)[k]
        return Array.isArray(v) ? Array.isArray(given) : typeof given === typeof v
      })
    if (
      [0, 1, 2].includes(step) &&
      ['pick', 'custom'].includes(mode) &&
      typeof base === 'string' &&
      matches(form, emptyTask()) &&
      form.skills.every((s) => typeof s === 'string') &&
      form.points.every((p) => matches(p, newPoint())) &&
      form.files.every((f) => matches(f, { id: '', name: '', size: 0 }))
    )
      return saved
  } catch {}
}
export function Publish({ task }: { task?: Task }) {
  const { params } = useRoute()
  const { w, commit, busy, toast, viewer } = useWorkspace()
  const source = params.get('project') || ''
  const linked = w.projects.find((p) => p.id === source)
  const storage =
    'aw-publish-v2-' + (viewer.mode === 'trial' ? viewer.id + '-' : '') + (task?.id || source || 'new')
  const current = task ? taskFields(task) : undefined
  const revision = current ? JSON.stringify(current) : ''
  const [cached] = useState(() => restore(storage))
  const [base, setBase] = useState(cached?.base ?? revision)
  const outdated = base !== revision
  const [form, setForm] = useState<TaskInput>(
    () => cached?.form || current || { ...emptyTask(), projectId: linked?.id || '', group: linked?.group || '' },
  )
  const [step, setStep] = useState(cached?.step || 0)
  const [mode, setMode] = useState<'pick' | 'custom'>(
    cached?.mode || (form.templateId || !form.points.length ? 'pick' : 'custom'),
  )
  const [overlay, setOverlay] = useState<'role' | 'exit' | 'library' | 'new' | Template>()
  const [replacement, setReplacement] = useState<Template>()
  const [sending, setSending] = useState(false)
  const [dirty, setDirty] = useState(!!cached)
  const [error, setError] = useState('')
  const assigned = !!task?.assigned.length
  const live = !!task && task.state !== '草稿'
  const project = w.projects.find((p) => p.id === form.projectId)
  const options = w.projects.filter((p) => (!p.archived && p.status !== '已完成') || p.id === form.projectId)
  const template = w.templates.find((t) => t.id === form.templateId)
  const selected = w.roles.find((r) => r.id === form.roleId)
  const back = listReturn(
    params.get('from'),
    source && linked ? '/projects/' + linked.id : live ? '/tasks/' + task.id : '/tasks',
  )
  useEffect(() => {
    if (dirty)
      try {
        sessionStorage.setItem(storage, JSON.stringify({ form, step, mode, base }))
      } catch {}
  }, [storage, form, step, mode, dirty, base])
  function useLatest() {
    if (!current) return
    setDirty(false)
    setStep(0)
    setError('')
    setBase(revision)
    setForm(current)
    setMode(current.templateId || !current.points.length ? 'pick' : 'custom')
    try {
      sessionStorage.removeItem(storage)
    } catch {}
    scrollTop()
  }
  function update(part: Partial<TaskInput>) {
    setDirty(true)
    setError('')
    setForm((prev) => ({ ...prev, ...part }))
  }
  function basic(part: Partial<TaskInput>) {
    const changeDate = part.start !== undefined || part.due !== undefined
    if (changeDate && template && !assigned)
      part.points = useTemplate(form.points, part.start ?? form.start, part.due ?? form.due)
    update(part)
  }
  function cancel() {
    try {
      sessionStorage.removeItem(storage)
    } catch {}
    go(back)
  }
  function exit() {
    if (dirty) setOverlay('exit')
    else cancel()
  }
  function show(i: number) {
    if (sending) return toast('请等待附件上传完成', true)
    if (i > step)
      for (let p = 0; p < i; p++) {
        const issue = validateTask(form, p)
        if (issue) {
          setStep(p)
          scrollTop()
          setError(issue)
          toast(issue, true)
          return
        }
      }
    setStep(i)
    setError('')
    scrollTop()
  }
  function choose(id: string, role: RoleInput) {
    if (id === form.roleId) return
    const per = splitBudget(form.budget, form.people)
    update({ roleId: id, skills: role.skills, fee: form.fee || per })
  }
  function selectTemplate(t: Template, confirmed = false) {
    if (assigned && task.done) return toast('已有确认记录，不能替换检查点模板', true)
    if (
      !confirmed &&
      !form.templateId &&
      form.points.length &&
      JSON.stringify(form.points) !== JSON.stringify([newPoint()])
    ) {
      setOverlay(undefined)
      setReplacement(t)
      return
    }
    setReplacement(undefined)
    update({ templateId: t.id, points: useTemplate(t.points, form.start, form.due) })
    setMode('pick')
    setOverlay(undefined)
    scrollTop()
  }
  function manual() {
    if (mode === 'custom') return
    setMode('custom')
    update({ templateId: '', points: form.points.length ? form.points : [newPoint()] })
  }
  async function save(draft: boolean) {
    if (outdated) {
      scrollTop()
      return toast('任务已在其他页面修改，请先核对最新内容', true)
    }
    if (sending) return toast('请等待附件上传完成', true)
    if (!draft) {
      for (let i = 0; i < 3; i++) {
        const issue =
          i === 2 && mode === 'pick' && !template
            ? '请选择一个检查点模板，或切换到新增检查点'
            : validateTask(form, i)
        if (issue) {
          setStep(i)
          scrollTop()
          setError(issue)
          toast(issue, true)
          return
        }
      }
    }
    const id = await commit(
      { type: 'task.save', id: task?.id, data: form, draft },
      draft ? '草稿已保存' : live ? '任务已更新' : '任务已发布',
    )
    if (id) {
      try {
        sessionStorage.removeItem(storage)
      } catch {}
      go(
        draft
          ? '/tasks?tab=草稿'
          : '/tasks/' + id + (params.has('from') ? '?from=' + encodeURIComponent(back) : ''),
        true,
      )
    }
  }
  const close = () => {
    setOverlay(undefined)
    scrollTop()
  }
  if (overlay === 'library')
    return (
      <TemplateLibrary select={selectTemplate} back={close} create={() => setOverlay('new')} open={setOverlay} />
    )
  if (overlay === 'new' || typeof overlay === 'object')
    return (
      <TemplateEditor
        editing={overlay === 'new'}
        template={overlay === 'new' ? undefined : overlay}
        select={selectTemplate}
        saved={selectTemplate}
        close={close}
      />
    )
  return (
    <div className="constrained publish">
      <PageTitle
        title={live ? '编辑任务' : '发布任务'}
        sub="按步骤完成配置，发布前可随时返回修改。"
        back={() => (step ? show(step - 1) : exit())}
      />
      {outdated && (
        <div className="callout">
          此任务在其他页面有新修改。请先保留本页需要的内容，再{' '}
          <button className="link" onClick={useLatest}>
            放弃本页修改并加载最新内容
          </button>
          。
        </div>
      )}
      <div className="wizard-tabs">
        {titles.map((title, i) => (
          <button
            key={title}
            onClick={() => show(i)}
            className={i === step ? 'on' : ''}
            aria-current={i === step ? 'step' : undefined}
          >
            <i>0{i + 1}</i>
            <span>{title}</span>
          </button>
        ))}
      </div>
      <div className="form-panel wizard-body">
        {step === 0 && (
          <>
            <h2>任务信息</h2>
            <div className="form-grid">
              <Field label="任务名称" required>
                <input
                  value={form.name}
                  onChange={(e) => update({ name: e.target.value })}
                  maxLength={100}
                  placeholder="请输入任务标题"
                />
              </Field>
              <Field label="任务模式" required>
                <Choice
                  value={form.mode}
                  onChange={(v) => update({ mode: v as TaskInput['mode'] })}
                  items={modes}
                  placeholder="请选择任务模式"
                />
              </Field>
              <Field label="预算（元）" required>
                <input
                  type="number"
                  value={form.budget || ''}
                  disabled={assigned}
                  onChange={(e) => {
                    const budget = Number(e.target.value)
                    update({
                      budget,
                      ...(form.roleId && form.fee === splitBudget(form.budget, form.people)
                        ? { fee: splitBudget(budget, form.people) }
                        : {}),
                    })
                  }}
                  min={0.01}
                  step={0.01}
                  placeholder="请输入预算上限"
                />
              </Field>
              <Field label="优先级">
                <Choice
                  value={form.priority}
                  items={priorities}
                  onChange={(v) => update({ priority: v as Task['priority'] })}
                />
              </Field>
              <Field label="关联项目">
                <Choice
                  value={form.projectId}
                  placeholder="选择项目"
                  options={options.map((p) => [p.id, p.name])}
                  onChange={(id) =>
                    update({
                      projectId: id,
                      milestoneId: '',
                      group: w.projects.find((p) => p.id === id)?.group ?? '',
                    })
                  }
                />
              </Field>
              <Field label="关联里程碑">
                <Choice
                  value={form.milestoneId}
                  disabled={!project}
                  placeholder={
                    project ? (project.milestones.length ? '选择里程碑' : '此项目暂无里程碑') : '请先选择项目'
                  }
                  options={project?.milestones.map((p) => [p.id, p.name])}
                  onChange={(milestoneId) => update({ milestoneId })}
                />
              </Field>
              <Field label="所属用户组" full>
                <Choice
                  value={form.group}
                  items={w.groups}
                  onChange={(group) => update({ group })}
                  placeholder="选择用户组"
                />
              </Field>
              <Field label="任务描述" required full>
                <textarea
                  maxLength={5000}
                  value={form.desc}
                  onChange={(e) => update({ desc: e.target.value })}
                  placeholder="请说明任务背景、交付要求与验收标准"
                />
              </Field>
            </div>
            <h2>时间和地点</h2>
            <div className="form-grid">
              <Field label="开始时间" required>
                <input type="date" value={form.start} onChange={(e) => basic({ start: e.target.value })} />
              </Field>
              <Field label="截止时间" required>
                <input
                  type="date"
                  min={form.start}
                  value={form.due}
                  onChange={(e) => basic({ due: e.target.value })}
                />
              </Field>
              <Field label="工作地点" required>
                <Choice
                  value={form.location}
                  items={stations}
                  placeholder="选择工作地点"
                  onChange={(v) =>
                    update({ location: v as Task['location'], city: v === '居家办公' ? '' : form.city })
                  }
                />
              </Field>
              <Field label="城市" required={form.location !== '居家办公'}>
                <input
                  maxLength={100}
                  disabled={!form.location || form.location === '居家办公'}
                  value={form.city}
                  placeholder={form.location === '居家办公' ? '不限城市' : '请输入城市'}
                  onChange={(e) => update({ city: e.target.value })}
                />
              </Field>
            </div>
            <Files value={form.files} onChange={(files) => update({ files })} setBusy={setSending} />
          </>
        )}
        {step === 1 && (
          <>
            <h2>选择角色</h2>
            <div className="role-choices">
              {w.roles.map((r) => (
                <button
                  key={r.id}
                  className={r.id === form.roleId ? 'selected' : ''}
                  disabled={assigned}
                  aria-pressed={r.id === form.roleId}
                  onClick={() => choose(r.id, r)}
                >
                  <RoleAvatar role={r} size={44} />
                  <strong>{r.name}</strong>
                  <small>{r.desc || r.category}</small>
                </button>
              ))}
              {!assigned && (
                <button className="new-role" onClick={() => setOverlay('role')}>
                  <Plus size={22} />
                  <strong>新增角色</strong>
                </button>
              )}
            </div>
            <h2>编辑角色</h2>
            <div className="form-grid">
              <Field label="角色名称" required>
                <input value={selected?.name || ''} placeholder="请先选择角色" disabled />
              </Field>
              <Field label="需要人数" required>
                <Choice
                  value={String(form.people)}
                  disabled={assigned}
                  items={Array.from({ length: 100 }, (_, i) => String(i + 1))}
                  onChange={(v) => {
                    const n = Number(v)
                    update({ people: n, fee: splitBudget(form.budget, n) })
                  }}
                />
              </Field>
              <Field label="单人预算（元）" required>
                <input
                  type="number"
                  min={0.01}
                  step={0.01}
                  value={form.fee || ''}
                  disabled={assigned}
                  placeholder="请输入单人预算"
                  onChange={(e) => update({ fee: Number(e.target.value) })}
                />
              </Field>
              <Field label="交付周期（天）">
                <input
                  type="number"
                  min="1"
                  max="365"
                  onBlur={() => {
                    if (!form.duration) update({ duration: 5 })
                  }}
                  value={form.duration || ''}
                  onChange={(e) => update({ duration: Number(e.target.value) })}
                />
              </Field>
              <div className="field">
                <span className="label">技术要求（选填）</span>
                <Skills items={w.skills} value={form.skills} onChange={(skills) => update({ skills })} />
              </div>
              <small className="budget-summary">
                预计结算 {money(settlement(form), 2)}　按 {form.people} 人计算，预算上限 {money(form.budget, 2)}
              </small>
              <Field label="能力要求（选填）" full>
                <textarea
                  value={form.requirements}
                  maxLength={5000}
                  placeholder="对此角色的特殊要求说明"
                  onChange={(e) => update({ requirements: e.target.value })}
                />
              </Field>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h2>检查点配置</h2>
            <div className="actions point-mode">
              <Button
                size="sm"
                className={mode === 'pick' ? 'rect picked' : 'rect'}
                disabled={!!task?.done}
                onClick={() => {
                  setMode('pick')
                  setError('')
                }}
              >
                从模板选择
              </Button>
              <Button size="sm" className={mode === 'custom' ? 'rect picked' : 'rect'} onClick={manual}>
                新增检查点
              </Button>
            </div>
            {mode === 'pick' ? (
              <>
                <div className="section-head template-choice">
                  <h2>选择模板</h2>
                  <div className="actions">
                    <Button
                      className="rect"
                      size="sm"
                      disabled={!!task?.done}
                      onClick={() => {
                        setOverlay('new')
                        scrollTop()
                      }}
                    >
                      <Plus size={15} />
                      新增检查点模板
                    </Button>
                    <Button
                      size="sm"
                      className="rect"
                      onClick={() => {
                        setOverlay('library')
                        scrollTop()
                      }}
                    >
                      检查点模板配置
                    </Button>
                  </div>
                </div>
                <div className="template-options">
                  {w.templates.map((t) => (
                    <div key={t.id} className={'option' + (t.id === form.templateId ? ' picked' : '')}>
                      <button
                        onClick={() => selectTemplate(t)}
                        aria-pressed={t.id === form.templateId}
                        disabled={!!task?.done}
                      >
                        <strong>{t.name}</strong>
                        <TemplateLabels template={t} />
                      </button>
                      <Button size="xs" onClick={() => setOverlay(t)}>
                        查看详情
                      </Button>
                    </div>
                  ))}
                </div>
                {template && (
                  <div className="selected-template">
                    <small>
                      已选「{template.name}」 · {form.points.length} 个检查点，计划日期按任务周期自动设置。
                    </small>
                    <button className="link" onClick={manual}>
                      调整检查点
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <h2>新增检查点</h2>
                <Points
                  points={form.points}
                  locked={task?.done}
                  change={(points) => update({ points, templateId: '' })}
                  start={form.start}
                  due={form.due}
                />
              </>
            )}
          </>
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <footer className="form-footer">
        {!live && (
          <Button className="push-left" disabled={busy || sending} onClick={() => void save(true)}>
            保存草稿
          </Button>
        )}
        {step > 0 && <Button onClick={() => show(step - 1)}>上一步</Button>}
        {(step > 0 || live) && <Button onClick={exit}>取消</Button>}
        {step < 2 ? (
          <Button tone="primary" onClick={() => show(step + 1)}>
            下一步 {step === 0 ? '配置角色' : '执行检查点配置'}
            <ArrowRight size={16} />
          </Button>
        ) : (
          <Button tone="primary" disabled={busy} onClick={() => void save(false)}>
            <ArrowUp size={17} />
            {live ? '保存修改' : '发布任务'}
          </Button>
        )}
      </footer>
      {overlay === 'role' && <RoleForm saved={choose} close={() => setOverlay(undefined)} />}
      {replacement && (
        <Confirm
          title="替换已编辑的检查点"
          close={() => {
            setMode('custom')
            setReplacement(undefined)
          }}
          confirm={() => selectTemplate(replacement, true)}
          submit="确认替换"
        >
          选择「{replacement.name}」将替换当前的 {form.points.length} 个检查点及计划日期。取消可保留已编辑内容。
        </Confirm>
      )}
      {overlay === 'exit' && (
        <Confirm title="退出编辑" close={() => setOverlay(undefined)} confirm={cancel} submit="放弃修改">
          当前编辑的内容尚未保存，退出将放弃本次修改。
        </Confirm>
      )}
    </div>
  )
}

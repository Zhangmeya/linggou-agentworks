import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { company, inviteCode } from '../domain/constants.ts'
import type { Task, WorkerInput } from '../domain/model.ts'
import { money, when } from '../domain/helpers.ts'
import { go, useRoute, useWorkspace } from './workspace'
import { Button, Choice, Field, Files, Modal, Panel, Tabs } from './ui'
import { Brand } from './Shell'
import { TrialInvite } from './Accounts'

export function Invite({ close, task }: { close: () => void; task?: Task }) {
  const { w, toast, viewer } = useWorkspace()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2400)
    return () => window.clearTimeout(timer)
  }, [copied])
  if (viewer.mode === 'trial') return <TrialInvite close={close} task={task} />
  const route = '#/join?code=' + inviteCode + (task ? '&task=' + encodeURIComponent(task.id) : '')
  const link = location.origin + '/' + route
  const desc =
    '【灵构智能 零工邀请】' +
    company +
    (task
      ? '邀请你报名「' + task.name + '」，单人预算 ' + money(task.fee, 2) + '。'
      : '邀请你加入企业零工库，参与任务协作。') +
    '\n请在本机浏览器打开邀请链接，填写邀请码 ' +
    inviteCode +
    '。\n' +
    link
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      toast('请选中邀请链接后手动复制', true)
    }
  }
  return (
    <Modal title={task ? '邀请报名' : '邀请零工'} close={close}>
      <div className="invite-line">
        <span>邀请链接</span>
        <input value={link} aria-label="邀请链接" readOnly onClick={(e) => e.currentTarget.select()} />
        <button type="button" aria-label="复制链接" onClick={() => void copy(link)}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      <div className="invite-line">
        <span>邀请码</span>
        <b>{inviteCode}</b>
        <small>累计邀请注册　{w.workers.filter((p) => p.invited).length} 人</small>
      </div>
      <div className="invite-text">{desc}</div>
      <Button tone="primary" onClick={() => void copy(link)}>
        {copied ? '已复制本机邀请链接' : '一键复制分享链接'}
      </Button>
      <small>
        演示链接仅限本机使用，不发送外部消息。　
        <a href={route} className="link">
          打开报名页
        </a>
      </small>
    </Modal>
  )
}

export function Join() {
  const { w, commit, busy } = useWorkspace()
  const { params } = useRoute()
  const [code, setCode] = useState(params.get('code') || '')
  const [taskId, setTaskId] = useState(params.get('task') || '')
  const tasks = w.tasks.filter((t) => t.state === '招募中' && !t.archived)
  const task = tasks.find((t) => t.id === taskId)
  const roleFor = (id: string) => w.roles.find((r) => r.id === tasks.find((t) => t.id === id)?.roleId)?.name || ''
  const [data, setData] = useState<WorkerInput>({ name: '', bio: '', city: '', role: roleFor(taskId) })
  const [workerId, setWorkerId] = useState('')
  const [uploading, setUploading] = useState(false)
  const [mode, setMode] = useState('新零工')
  const [receipt, setReceipt] = useState<{ name: string; task?: string }>()
  const existing = mode === '在库零工' && !!task
  const unavailable = Boolean(taskId && !task)
  const candidates = w.workers
    .filter((w) => !task?.applicants.includes(w.id) && !task?.assigned.includes(w.id))
    .sort((a, b) => Number(b.role === roleFor(taskId)) - Number(a.role === roleFor(taskId)))
  function patch(part: Partial<WorkerInput>) {
    setData((v) => ({ ...v, ...part }))
  }
  function switchTask(id: string) {
    if (!data.role || data.role === roleFor(taskId)) patch({ role: roleFor(id) })
    setTaskId(id)
    setWorkerId('')
  }
  async function save() {
    if (unavailable || uploading) return
    const id = await commit(
      existing
        ? { type: 'task.apply', code, workerId, taskId }
        : { type: 'worker.join', data, code, taskId: taskId || undefined },
    )
    if (id)
      setReceipt({
        name: existing ? candidates.find((v) => v.id === id)?.name || '' : data.name,
        task: task?.name,
      })
  }
  const back = () => go(task ? '/tasks/' + taskId : '/workers')
  return (
    <div className="join">
      <Panel>
        <Brand />
        <h1>{receipt ? (receipt.task ? '报名已提交' : '已加入零工库') : task ? '任务报名' : '加入企业零工库'}</h1>
        <p className="subtitle">{company}</p>
        {receipt ? (
          <div className="stack">
            <p>
              {receipt.name}，
              {receipt.task
                ? '你已报名「' + receipt.task + '」，请等待企业审核。'
                : '你的资料已保存到本机工作区。'}
            </p>
            <Button tone="primary" onClick={back}>
              {receipt.task ? '查看任务' : '查看零工库'}
            </Button>
          </div>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <Field label="邀请码" required>
              <input required maxLength={100} value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <Field label="报名任务">
              <Choice
                value={taskId}
                placeholder="仅加入零工库"
                options={[
                  ...(unavailable ? [[taskId, '原任务已停止招募'] as [string, string]] : []),
                  ...tasks.map((t) => [t.id, t.name + ' · ' + roleFor(t.id)] as [string, string]),
                ]}
                onChange={switchTask}
              />
            </Field>
            {unavailable && <div className="form-error">该任务已停止招募，请重新选择。</div>}
            {task && (
              <>
                <div className="join-brief">
                  <strong>
                    {roleFor(task.id)} · 还需 {task.people - task.assigned.length} 人 · 单人预算{' '}
                    {money(task.fee, 2)}
                  </strong>
                  <small>
                    {when(task.start)} — {when(task.due)}　{task.location} {task.city}
                  </small>
                  <p>{task.desc}</p>
                  {task.requirements && <small>能力要求　{task.requirements}</small>}
                </div>
                <Tabs tabs={['新零工', '在库零工']} value={mode} onChange={setMode} />
              </>
            )}
            {existing ? (
              <Field label="选择在库零工" required>
                <Choice
                  required
                  value={workerId}
                  onChange={setWorkerId}
                  placeholder={candidates.length ? '请选择报名人' : '所有在库零工均已报名或指派'}
                  options={candidates.map((w) => [w.id, w.name + ' · ' + w.role + ' · ' + w.city])}
                />
              </Field>
            ) : (
              <>
                <div className="form-grid">
                  <Field label="姓名" required>
                    <input
                      required
                      maxLength={100}
                      value={data.name}
                      onChange={(e) => patch({ name: e.target.value })}
                    />
                  </Field>
                  <Field label="城市" required>
                    <input
                      required
                      maxLength={100}
                      value={data.city}
                      onChange={(e) => patch({ city: e.target.value })}
                    />
                  </Field>
                </div>
                <Field label="角色" required>
                  <Choice
                    required
                    value={data.role}
                    onChange={(role) => patch({ role })}
                    placeholder="请选择角色"
                    items={w.roles.map((r) => r.name)}
                  />
                </Field>
                <Field label="个人简介">
                  <textarea maxLength={250} value={data.bio} onChange={(e) => patch({ bio: e.target.value })} />
                </Field>
                <details className="join-samples">
                  <summary>添加代表作品（选填）</summary>
                  <Files
                    title="代表作品"
                    value={data.samples ?? []}
                    onChange={(samples) => patch({ samples })}
                    setBusy={setUploading}
                  />
                </details>
              </>
            )}
            <small>本机演示，不验证真实身份。请使用示例资料。</small>
            <Button
              tone="primary"
              type="submit"
              disabled={busy || unavailable || uploading || (existing && !candidates.length)}
            >
              {task ? (existing ? '提交报名' : '加入零工库并报名') : '确认加入'}
            </Button>
            <button type="button" onClick={back}>
              {task ? '返回任务' : '返回零工库'}
            </button>
          </form>
        )}
      </Panel>
    </div>
  )
}

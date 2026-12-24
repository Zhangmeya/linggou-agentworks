import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, RefreshCw, UserRoundPlus } from 'lucide-react'
import type { Account, AuditEntry, Invitation, Member, Task } from '../domain/model.ts'
import { money, stamp } from '../domain/helpers.ts'
import { intranetMode, offlineInfo, request, authenticate } from './client'
import { go, useWorkspace } from './workspace'
import { Badge, Button, Confirm, Empty, Field, Modal, PageTitle, Panel, SearchBox, Tabs } from './ui'
import { Table } from './Lists'

export function PasswordForm({ close }: { close: () => void }) {
  const { toast } = useWorkspace()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const pending = useRef(false)
  async function change() {
    if (pending.current) return
    if (password !== again) return toast('两次输入的密码不同', true)
    pending.current = true
    try {
      await authenticate('password', { current, password })
      close()
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      pending.current = false
    }
  }
  return (
    <Modal title="修改密码" width={440} close={close} save={change} submit="确认修改">
      <Field label="当前密码" required>
        <input
          autoFocus
          required
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </Field>
      <Field label="新密码" required>
        <input
          required
          minLength={12}
          maxLength={128}
          type="password"
          placeholder="12 至 128 位，至少 5 种不同字符"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <Field label="再次输入新密码" required>
        <input
          required
          minLength={12}
          maxLength={128}
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </Field>
      <small>保存后，其他设备上的登录会话将失效。</small>
    </Modal>
  )
}

type Created = Invitation & { code: string }
function InviteList({ member, revoke }: { member?: boolean; revoke?: (id: string) => void }) {
  const { toast } = useWorkspace()
  const [items, setItems] = useState<Invitation[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    request<Invitation[]>('invitations')
      .then(setItems)
      .catch((e) => setError(e.message))
  }, [])
  async function cancel(id: string) {
    if (busy) return
    setBusy(true)
    try {
      await request('invitations/revoke', { id })
      setItems((prev) => prev?.filter((v) => v.id !== id))
      revoke?.(id)
      toast('邀请已撤销')
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      setBusy(false)
    }
  }
  if (error) return <div className="form-error">{error}</div>
  if (!items) return <small>正在读取有效邀请…</small>
  const list = items.filter((i) => member || !i.memberId)
  return (
    <div className="invite-records">
      {list.map((i) => (
        <article key={i.id}>
          <div>
            <strong>{i.scope}</strong>
            <small>
              {i.label}　有效至 {stamp(new Date(i.expires).toISOString())}
            </small>
          </div>
          <Button size="xs" disabled={busy} onClick={() => void cancel(i.id)}>
            撤销
          </Button>
        </article>
      ))}
      {!list.length && <Empty>暂无有效邀请</Empty>}
    </div>
  )
}
export function TrialInvite({ close, task, member }: { close: () => void; task?: Task; member?: Member }) {
  const { viewer, toast, w } = useWorkspace()
  const [item, setItem] = useState<Created>()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2500)
    return () => window.clearTimeout(timer)
  }, [copied])
  const [error, setError] = useState('')
  const [records, setRecords] = useState(false)
  const initialized = useRef(false)
  const make = useCallback(async () => {
    setError('')
    setItem(undefined)
    setCopied(false)
    try {
      setItem(await request<Created>('invitations', { taskId: task?.id, memberId: member?.id }))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [task?.id, member?.id])
  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true
      void make()
    }
  }, [make])
  const route = item ? '#/join?code=' + encodeURIComponent(item.code) : ''
  const url = location.origin + '/' + route
  const text =
    '【灵构智能】' +
    viewer.company +
    (member
      ? '邀请你激活' + member.role + '账号。'
      : task
        ? '邀请你报名「' + task.name + '」，单人预算 ' + money(task.fee, 2) + '。'
        : '邀请你加入企业零工库，参与任务协作。') +
    (offlineInfo()
      ? '\n仅限这台电脑使用。请在本机其他浏览器或隐私窗口打开，72 小时内有效。\n'
      : '\n此链接限一人使用，72 小时内有效。\n') +
    url
  async function copy(value: string) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
      else {
        const field = document.createElement('textarea')
        const active = document.activeElement
        field.value = value
        field.readOnly = true
        field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0'
        const scope = active?.closest('dialog[open]') || document.querySelector('dialog[open]') || document.body
        scope.appendChild(field)
        try {
          field.focus({ preventScroll: true })
          field.select()
          if (!document.execCommand('copy')) throw Error('复制不可用')
        } finally {
          field.remove()
          if (active instanceof HTMLElement) active.focus({ preventScroll: true })
        }
      }
      setCopied(true)
    } catch {
      toast('请选中上方邀请链接手动复制', true)
    }
  }
  return (
    <Modal title={member ? '邀请成员 · ' + member.name : task ? '邀请报名' : '邀请零工'} close={close}>
      {item ? (
        <>
          <div className="invite-line">
            <span>邀请链接</span>
            <input onClick={(e) => e.currentTarget.select()} readOnly aria-label="邀请链接" value={url} />
            <button aria-label="复制链接" type="button" onClick={() => void copy(url)}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          </div>
          <div className="invite-line">
            <span>邀请码</span>
            <strong>{item.code}</strong>
            <small>有效至 {stamp(new Date(item.expires).toISOString())}</small>
          </div>
          <div className="invite-text">{text}</div>
          <Button tone="primary" onClick={() => void copy(url)}>
            {copied ? '已复制' : '一键复制分享链接'}
          </Button>
          <div className="spread">
            <small>
              {member
                ? '重新生成会撤销旧邀请'
                : '累计邀请注册 ' + w.workers.filter((v) => v.invited).length + ' 人'}
            </small>
            <button className="link" type="button" onClick={() => void copy(text)}>
              复制完整邀请
            </button>
          </div>
        </>
      ) : error ? (
        <div className="form-error" role="alert">
          {error}
        </div>
      ) : (
        <small>正在生成邀请…</small>
      )}
      {location.protocol === 'http:' && (
        <small>
          {intranetMode()
            ? '请将链接单独发送给受邀人，在公司内网打开并设置测试专用密码。'
            : offlineInfo()
              ? '仅限本机使用。请在另一浏览器或隐私窗口打开邀请链接，或输入邀请码。'
              : '当前为回环地址，链接仅能在本机使用。跨设备内测需配置 HTTPS 入口。'}
        </small>
      )}
      <div className="spread">
        <button className="link" type="button" onClick={() => setRecords(!records)}>
          {records ? '收起记录' : '查看和撤销有效邀请'}
        </button>
        <Button
          size="sm"
          disabled={!item && !error}
          onClick={() => {
            setRecords(false)
            void make()
          }}
        >
          {error ? '重新生成' : member ? '替换邀请' : '再生成一份'}
        </Button>
      </div>
      {records && (
        <InviteList
          member={!!member}
          revoke={(id) => {
            if (id === item?.id) {
              setItem(undefined)
              setError('此邀请已撤销')
            }
          }}
        />
      )}
    </Modal>
  )
}
const operations: Record<string, string> = {
  'fund.credit': '模拟充值',
  login: '登录',
  logout: '退出登录',
  password: '修改密码',
  reset: '重设密码',
  register: '完成注册',
  init: '初始化',
  disable: '停用账号',
  enable: '启用账号',
  upload: '上传附件',
  'invite.create': '生成邀请',
  'invite.revoke': '撤销邀请',
  'task.save': '保存任务',
  'task.assign': '指派执行人',
  'task.apply': '提交报名',
  'task.log': '工作日志',
  'task.punch': '工作打卡',
  'task.submit': '提交验收',
  'task.approve': '验收通过',
  'task.return': '退回修改',
  'task.pay': '模拟付款',
  'task.point': '确认检查点',
  'project.save': '保存项目',
  'milestone.save': '保存里程碑',
  'milestone.toggle': '更新里程碑',
  'dispute.create': '发起争议',
  'dispute.resolve': '解决争议',
  'role.save': '保存角色',
  'role.remove': '删除角色',
  'member.save': '保存成员',
  'setting.save': '保存配置',
  'invoice.save': '发票登记',
  'template.save': '保存模板',
  'worker.profile': '更新零工资料',
  term: '更新分类',
  archive: '变更归档',
  'notice.read': '查看通知',
  chat: '对话',
  dashboard: '工作台切换',
  snapshot: '数据备份',
  'files.prune': '清理历史附件',
}
export function AccountManagement() {
  const { w, viewer, toast } = useWorkspace()
  const [tab, setTab] = useState('企业成员')
  const [data, setData] = useState<{ accounts: Account[]; events: AuditEntry[] }>()
  const [q, setQ] = useState('')
  const [invite, setInvite] = useState<Member>()
  const [change, setChange] = useState<Account>()
  const [busy, setBusy] = useState(false)
  const refresh = useCallback(async () => {
    try {
      setData(await request('accounts'))
    } catch (e) {
      toast((e as Error).message, true)
    }
  }, [toast])
  useEffect(() => {
    void refresh()
  }, [refresh, tab, w])
  const accounts = data?.accounts || []
  const people = tab === '零工账号' ? accounts.filter((a) => a.role === '零工') : w.members
  async function toggle() {
    if (busy || !change) return
    setBusy(true)
    try {
      await request('accounts/status', { id: change.id, disabled: !change.disabled })
      setChange(undefined)
      await refresh()
      toast(change.disabled ? '已启用该账号' : '已停用并结束现有会话')
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageTitle
        title="账号管理"
        sub="管理登录权限、一次性邀请和最近 200 条操作记录。"
        actions={
          <Button onClick={() => go('/members')}>
            <UserRoundPlus size={16} />
            管理成员
          </Button>
        }
      />
      <Panel className="list-panel">
        <div className="tools">
          <Tabs
            tabs={['企业成员', '零工账号', '有效邀请', '操作记录']}
            value={tab}
            onChange={(name) => {
              setTab(name)
              setQ('')
            }}
          />
          <div className="filters">
            {!['操作记录', '有效邀请'].includes(tab) && (
              <SearchBox placeholder="搜索姓名 / 账号" value={q} onChange={setQ} />
            )}
            <Button size="sm" onClick={() => void refresh()}>
              <RefreshCw size={14} />
              刷新
            </Button>
          </div>
        </div>
        {tab === '有效邀请' ? (
          <InviteList key={data?.events[0]?.id} member />
        ) : tab === '操作记录' ? (
          <Table
            headers={['时间', '操作人', '操作', '关联记录']}
            rows={(data?.events || []).map((e) => ({
              id: String(e.id),
              cells: [
                new Date(e.at).toLocaleString('zh-CN'),
                e.actor,
                operations[e.action] || e.action,
                e.target || '—',
              ],
            }))}
          />
        ) : !data ? (
          <Empty>正在加载账号…</Empty>
        ) : (
          <Table
            headers={['姓名', '账号', '权限', '最近登录', '状态', '操作']}
            rows={people
              .filter((m) =>
                (m.name + ' ' + (accounts.find((a) => a.id === m.id)?.username || ''))
                  .toLowerCase()
                  .includes(q.trim().toLowerCase()),
              )
              .map((m) => {
                const a = accounts.find((u) => u.id === m.id)
                return {
                  id: m.id,
                  cells: [
                    m.name,
                    a?.username || '—',
                    m.role,
                    a?.lastLogin ? new Date(a.lastLogin).toLocaleString('zh-CN') : '—',
                    <Badge color={!a ? 'orange' : a.disabled ? 'red' : 'green'}>
                      {!a ? '待激活' : a.disabled ? '已停用' : '正常'}
                    </Badge>,
                    !a ? (
                      <button className="link" onClick={() => setInvite(w.members.find((v) => v.id === m.id))}>
                        生成邀请
                      </button>
                    ) : a.id === viewer.id ? (
                      '当前账号'
                    ) : a.id === 'user0' ? (
                      '初始管理员'
                    ) : (
                      <button className="link" onClick={() => setChange(a)}>
                        {a.disabled ? '启用' : '停用'}
                      </button>
                    ),
                  ],
                }
              })}
          />
        )}
      </Panel>
      {invite && (
        <TrialInvite
          member={invite}
          close={() => {
            setInvite(undefined)
            void refresh()
          }}
        />
      )}
      {change && (
        <Confirm
          title={change.disabled ? '启用账号' : '停用账号'}
          submit={change.disabled ? '启用' : '停用'}
          close={() => setChange(undefined)}
          confirm={toggle}
        >
          {change.disabled
            ? '允许「' + change.name + '」重新登录。'
            : '停用「' + change.name + '」后，将立即结束该账号的登录会话并撤销其发出的有效邀请。业务记录会保留。'}
        </Confirm>
      )}
    </>
  )
}

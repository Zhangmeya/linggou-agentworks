import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, KeyRound, LockKeyhole, RefreshCw, Info } from 'lucide-react'
import type { InvitePreview, Viewer } from '../domain/model.ts'
import { money, when } from '../domain/helpers.ts'
import { authenticate, offlineInfo, clearForms, observeSession, request, session, signOut } from './client'
import { Button, Choice, Field, Panel } from './ui'
import { OfflineSetup } from './OfflineSetup'
import { intranetMode } from './client'
import { Brand } from './Shell'
import { go, useRoute, WorkspaceProvider } from './workspace'

export function AccessGate({ children }: { children: ReactNode }) {
  const { path, params } = useRoute()
  const [identity, setIdentity] = useState<Awaited<ReturnType<typeof session>>>()
  const [problem, setProblem] = useState('')
  const load = useCallback(() => {
    setIdentity(undefined)
    setProblem('')
    session()
      .then(setIdentity)
      .catch((e) => setProblem(e.message))
  }, [])
  useEffect(() => {
    load()
    const stop = observeSession(load)
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('aw-authentication') : null
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === 'logout') clearForms()
        load()
      }
    return () => {
      stop()
      channel?.close()
    }
  }, [load])
  if (!identity)
    return (
      <div className="splash">
        <img src="/brand.svg" width="60" alt="灵构智能" />
        <h2>AgentWorks</h2>
        {problem || '正在连接企业交付空间…'}
        {problem && (
          <Button tone="primary" onClick={load}>
            <RefreshCw size={16} />
            重新连接
          </Button>
        )}
      </div>
    )
  if (identity.offline?.setup) return <OfflineSetup other={identity.offline.other} />
  if (identity.mode === 'trial' && (!identity.viewer || path === '/join'))
    return (
      <Entry
        key={params.get('code') || path}
        company={identity.company}
        viewer={identity.viewer}
        initialCode={path === '/join' ? params.get('code') || '' : ''}
      />
    )
  return (
    <WorkspaceProvider key={identity.viewer?.id} account={identity.viewer?.id}>
      {children}
    </WorkspaceProvider>
  )
}

function Entry({ company, viewer, initialCode }: { company: string; viewer?: Viewer; initialCode: string }) {
  const { path } = useRoute()
  const offline = offlineInfo()
  const [code, setCode] = useState(initialCode)
  const [preview, setPreview] = useState<InvitePreview>()
  const [page, setPage] = useState<'login' | 'check' | 'signup'>(
    initialCode || path === '/join' ? 'check' : 'login',
  )
  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [role, setRole] = useState('')
  const [bio, setBio] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [problem, setProblem] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [show, setShow] = useState(false)
  const check = useCallback(async (value: string) => {
    setWaiting(true)
    setProblem('')
    try {
      const data = await request<InvitePreview>('invitations/check', { code: value.trim() }, { auth: true })
      setPreview(data)
      setRole(data.task?.role || '')
      setPage('signup')
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setWaiting(false)
    }
  }, [])
  useEffect(() => {
    document.title = (initialCode ? '接受邀请' : '账号登录') + ' · 灵构智能'
    if (initialCode) void check(initialCode)
  }, [initialCode, check])
  const registration = page === 'signup' && preview
  const task = preview?.task
  const accepting = !!(viewer?.role === '零工' && task)
  function clear() {
    setPage('login')
    setPassword('')
    setAgain('')
    setPreview(undefined)
    setProblem('')
    if (path === '/join' || viewer) go('/', true)
  }
  async function submit() {
    if (waiting) return
    if (page === 'check') return check(code)
    setWaiting(true)
    setProblem('')
    try {
      if (viewer) {
        if (accepting) {
          await request('invitations/accept', { code })
          go('/', true)
        } else {
          if (!initialCode) history.replaceState(null, '', '#/join?code=' + encodeURIComponent(code.trim()))
          await signOut(true)
        }
      } else if (page === 'login') {
        if (preview && !initialCode)
          history.replaceState(null, '', '#/join?code=' + encodeURIComponent(code.trim()))
        await authenticate('login', { username, password }, !!preview || path !== '/join')
      } else if (preview) {
        if (password !== again) throw Error('两次输入的密码不同')
        await authenticate('register', {
          username,
          password,
          code: code.trim(),
          data: preview.member ? undefined : { name, city, role, bio },
        })
      }
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setWaiting(false)
    }
  }
  const heading =
    page === 'check'
      ? '验证邀请'
      : page === 'login'
        ? '登录企业交付空间'
        : viewer
          ? accepting
            ? '确认报名'
            : '切换账号'
          : preview?.member
            ? '激活成员账号'
            : task
              ? '加入零工库并报名'
              : '加入企业零工库'
  return (
    <main className="access">
      <div className="access-wrap">
        <Brand />
        <Panel className="access-panel">
          <header>
            <h1>{heading}</h1>
            <p>{company}</p>
          </header>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            {registration && task && (
              <div className="join-brief">
                <strong>
                  {task.name} · {task.role}
                </strong>
                <small>
                  {when(task.start)} — {when(task.due)}　{task.location} {task.city}
                </small>
                <p>{task.desc}</p>
                {task.requirements && <small>能力要求　{task.requirements}</small>}
                <b>单人预算　{money(task.fee, 2)}</b>
              </div>
            )}
            {page === 'check' ? (
              <Field label="邀请码">
                <input
                  required
                  autoFocus
                  maxLength={100}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="请粘贴收到的邀请码"
                />
              </Field>
            ) : viewer ? (
              <p className="explain">
                {viewer.name}，
                {accepting
                  ? '将使用当前零工账号报名，提交后请等待企业审核。'
                  : '当前账号已登录。需激活其他账号时，请先退出或在另一个浏览器打开邀请链接。'}
              </p>
            ) : (
              <>
                {registration &&
                  (preview.member ? (
                    <div className="join-brief">
                      <strong>
                        {preview.member.name} · {preview.member.role}
                      </strong>
                      <small>请为该成员设置登录账号和密码。</small>
                    </div>
                  ) : (
                    <>
                      <div className="form-grid">
                        <Field label="姓名" required>
                          <input required value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
                        </Field>
                        <Field label="城市" required>
                          <input value={city} required maxLength={50} onChange={(e) => setCity(e.target.value)} />
                        </Field>
                      </div>
                      <Field label="任务角色" required>
                        <Choice
                          required
                          placeholder="选择角色"
                          items={preview.roles}
                          value={role}
                          onChange={setRole}
                        />
                      </Field>
                      <Field label="个人简介">
                        <input
                          maxLength={250}
                          value={bio}
                          onChange={(e) => setBio(e.target.value)}
                          placeholder="填写擅长的工作，加入后可补充作品"
                        />
                      </Field>
                    </>
                  ))}
                <Field label="登录账号">
                  <input
                    autoComplete="username"
                    required
                    autoFocus={!registration}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={registration ? '3 至 64 位英文或数字，可用 . _ @ -' : '请输入账号'}
                    maxLength={64}
                  />
                </Field>
                <Field label="登录密码">
                  <input
                    autoComplete={registration ? 'new-password' : 'current-password'}
                    required
                    type={show ? 'text' : 'password'}
                    maxLength={128}
                    minLength={registration ? 12 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={registration ? '12 至 128 位，至少 5 种不同字符' : '请输入密码'}
                  />
                </Field>
                {registration && (
                  <Field label="确认密码">
                    <input
                      autoComplete="new-password"
                      required
                      type={show ? 'text' : 'password'}
                      value={again}
                      maxLength={128}
                      onChange={(e) => setAgain(e.target.value)}
                      placeholder="请再次输入密码"
                    />
                  </Field>
                )}
                <label className="show-password">
                  <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
                  显示密码
                </label>
              </>
            )}
            {problem && (
              <div className="form-error" role="alert">
                {problem}
              </div>
            )}
            <Button type="submit" tone="primary" disabled={waiting}>
              {waiting
                ? '请稍候…'
                : viewer && page !== 'check'
                  ? accepting
                    ? '确认提交'
                    : '退出当前账号'
                  : page === 'check'
                    ? '验证邀请'
                    : page === 'login'
                      ? '登录'
                      : '确认注册'}
              <ArrowRight size={16} />
            </Button>
            {page === 'login' && !preview && !viewer ? (
              <button
                type="button"
                className="access-link"
                onClick={() => {
                  setProblem('')
                  setPage('check')
                }}
              >
                <KeyRound size={15} />
                使用邀请码加入
              </button>
            ) : (
              <>
                {!viewer && registration && task && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setPage('login')
                      setProblem('')
                      setPassword('')
                    }}
                  >
                    已有零工账号，登录报名 <ArrowUpRight size={14} />
                  </button>
                )}
                <button type="button" className="access-link" onClick={clear}>
                  {viewer ? '返回工作区' : '返回登录'}
                </button>
              </>
            )}
          </form>
        </Panel>
        <small className="access-note">
          {intranetMode() ? <Info size={14} /> : <LockKeyhole size={13} />}
          {intranetMode()
            ? '内网试用 · 连接未加密，请使用测试专用密码'
            : offline
              ? '本机离线版 · 数据保存在本机'
              : '企业内测 · 仅限受邀人员使用'}
          {offline && page === 'login' && !preview && <a href={offline.other}>进入体验样例</a>}
        </small>
      </div>
    </main>
  )
}

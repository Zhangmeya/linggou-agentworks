import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Check,
  Archive,
  Layers3,
  PanelTop,
  Building2,
  UsersRound,
  ShieldCheck,
  KeyRound,
  LogOut,
  HardDriveDownload,
  ArrowLeftRight,
} from 'lucide-react'
import { offlineInfo, request, signOut } from './client'
import { PasswordForm } from './Accounts'
import { stamp } from '../domain/helpers.ts'
import { go, useRoute, useWorkspace } from './workspace'
import { Empty, Modal } from './ui'

const groups = [
  {
    name: '',
    items: [
      ['/chat', 'AI 对话'],
      ['/', '工作台'],
    ],
  },
  {
    name: '任务交付',
    items: [
      ['/tasks', '任务中心'],
      ['/projects', '项目管理'],
      ['/disputes', '争议管理'],
    ],
  },
  {
    name: '人员与能力',
    items: [
      ['/workers', '零工库'],
      ['/roles', '任务角色'],
      ['/skills', '技能标签'],
      ['/templates', '检查点模板'],
    ],
  },
  {
    name: 'Agent管理',
    items: [
      ['/agents', '智能体管理'],
      ['/models', '模型配置'],
      ['/api', 'API接入'],
    ],
  },
  {
    name: '财务结算',
    items: [
      ['/finance', '财务中心'],
      ['/invoices', '发票管理'],
    ],
  },
  {
    name: '企业设置',
    items: [
      ['/members', '成员与权限'],
      ['/groups', '用户分组'],
    ],
  },
]
const labels = Object.fromEntries(groups.flatMap((group) => group.items))
const titles: Record<string, string> = {
  '/publish': '发布任务',
  '/archive': '归档记录',
  '/notifications': '待办与通知',
  '/join': '加入零工库',
  '/accounts': '账号管理',
  '/profile': '我的资料',
  '/work': '我的任务',
}
export function Brand() {
  const offline = offlineInfo()
  return (
    <a className="brand" href="#/" title="打开工作台">
      <img width="42" height="42" src="/brand.svg" alt="" />
      <span>
        <strong>AgentWorks</strong>
        <small>灵构智能 · {offline ? (offline.sample ? '体验样例' : '本机工作区') : '企业交付空间'}</small>
      </span>
    </a>
  )
}
export function Shell({ children }: { children: ReactNode }) {
  const { w, commit, viewer, toast } = useWorkspace()
  const { name: admin, company, role } = viewer
  const staff = role === '企业管理员' || role === '项目负责人'
  const trial = viewer.mode === 'trial'
  const [password, setPassword] = useState(false)
  const offline = offlineInfo()
  const [saving, setSaving] = useState(false)
  type Backup = { file: string; summary: { projects: number; tasks: number; files: number } }
  const [snapshot, setSnapshot] = useState<Backup>()
  async function saveBackup() {
    if (saving) return
    setSaving(true)
    try {
      const saved = await request<Backup>('offline/backup', {}, { timeout: 120000 })
      setMenu('')
      setMobile(false)
      setSnapshot(saved)
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      setSaving(false)
    }
  }
  const nav =
    role === '零工'
      ? [
          {
            name: '零工协作',
            items: [
              ['/work', '我的任务'],
              ['/profile', '我的资料'],
            ],
          },
        ]
      : role === '财务专员'
        ? groups.filter((g) => g.name === '财务结算')
        : role === '项目负责人'
          ? groups.filter((g) => !['Agent管理', '财务结算', '企业设置'].includes(g.name))
          : groups.map((g) =>
              trial && g.name === '企业设置' ? { ...g, items: [...g.items, ['/accounts', '账号管理']] } : g,
            )
  async function logout() {
    try {
      await signOut()
    } catch (e) {
      toast((e as Error).message, true)
    }
  }
  const route = useRoute()
  const [mobile, setMobile] = useState(false)
  const [menu, setMenu] = useState<'bell' | 'company' | 'user' | ''>('')
  const mainRef = useRef<HTMLElement>(null)
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  const mobileClose = useRef<HTMLButtonElement>(null)
  const previousTrigger = useRef<HTMLElement | null>(null)
  const activeRef = useRef<HTMLAnchorElement>(null)
  const path = '/' + route.section
  const active =
    role === '零工'
      ? path === '/profile'
        ? path
        : '/work'
      : role === '财务专员'
        ? path === '/invoices'
          ? path
          : '/finance'
        : path === '/publish'
          ? '/tasks'
          : path
  const rootLabel = !staff ? labels[active] || titles[active] : labels[path] || titles[path] || '工作台'
  const subLabel = route.id
    ? (
        {
          work: '任务详情',
          tasks: '任务详情',
          projects: '项目详情',
          templates: route.id === 'new' ? '新增检查点模板' : route.part ? '编辑模板' : '检查点模板详情',
          publish: '编辑任务',
        } as Record<string, string>
      )[route.section]
    : ''
  const isDash = staff && route.section === ''
  const isAI = staff && route.section === 'chat'
  const isGlass = isDash || isAI
  const trend = isDash && w.dashboard === 'trend'
  const unread = w.notices.filter((n) => !n.read).length
  const lastPage = useRef('')
  useEffect(() => {
    if (lastPage.current !== route.path) mainRef.current?.scrollTo(0, 0)
    lastPage.current = route.path
    setMenu('')
    setMobile(false)
    document.title = (subLabel || rootLabel) + ' · 灵构智能灵工平台 AgentWorks'
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [route.href, route.path, rootLabel, subLabel])
  useEffect(() => {
    if (!mobile) return
    const wide = window.matchMedia?.('(min-width:981px)')
    const reset = () => {
      if (wide?.matches) setMobile(false)
    }
    wide?.addEventListener('change', reset)
    mobileClose.current?.focus({ preventScroll: true })
    activeRef.current?.scrollIntoView({ block: 'nearest' })
    return () => {
      wide?.removeEventListener('change', reset)
      mobileTrigger.current?.focus({ preventScroll: true })
    }
  }, [mobile])
  useEffect(() => {
    if (menu) {
      const first = document.querySelector<HTMLElement>('.popover :is(button:not(:disabled),a[href])')
      first?.focus({ preventScroll: true })
    } else if (previousTrigger.current) {
      previousTrigger.current.focus({ preventScroll: true })
      previousTrigger.current = null
    }
    if (!menu && !mobile) return
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (menu) setMenu('')
        else setMobile(false)
      }
      if (event.key !== 'Tab') return
      const area = document.querySelector(menu ? '.popover' : '.sidebar')
      const items = Array.from(area?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]') || []).filter(
        (el) => el.getClientRects().length,
      )
      if (!items.length) return
      const first = items[0],
        last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [mobile, menu])
  function toggle(panel: typeof menu) {
    previousTrigger.current = document.activeElement as HTMLElement
    setMenu(menu === panel ? '' : panel)
  }
  return (
    <div
      className={
        'shell' +
        (isGlass ? ' glass' : '') +
        (isAI ? ' ai-bg' : '') +
        (trend ? ' trend-bg' : '') +
        (mobile ? ' expanded' : '')
      }
    >
      {mobile && (
        <button className="side-shade" tabIndex={-1} aria-label="收起菜单" onClick={() => setMobile(false)} />
      )}
      <aside className="sidebar" id="navigation" inert={!!menu} aria-label="工作区导航">
        <div className="brand-row">
          <Brand />
          <button ref={mobileClose} className="mobile-btn" onClick={() => setMobile(false)} aria-label="关闭导航">
            <X />
          </button>
        </div>
        <nav aria-label="主导航">
          {nav.map((g) => (
            <div className="nav-group" key={g.name}>
              {g.name && <div className="nav-label">{g.name}</div>}
              {g.items.map(([href, label]) => (
                <a
                  href={'#' + href}
                  key={href}
                  ref={active === href ? activeRef : null}
                  aria-current={active === href ? 'page' : undefined}
                  onClick={() => {
                    setMobile(false)
                    setMenu('')
                  }}
                  className={
                    'nav-item' + (href === '/chat' ? ' ai-link' : '') + (active === href ? ' current' : '')
                  }
                >
                  {href === '/chat' && <img src="/spark.svg" width="20" alt="" />}
                  {label}
                </a>
              ))}
            </div>
          ))}
        </nav>
        {offline && !trial && (
          <a className="offline-switch" href={offline.other}>
            <ArrowLeftRight size={15} />
            返回本机工作区
          </a>
        )}
        <button className="profile" onClick={() => toggle('user')} aria-expanded={menu === 'user'}>
          <span className="initial">{admin[0]}</span>
          <span>
            <strong>{admin}</strong>
            <small>{role}</small>
          </span>
        </button>
      </aside>
      {menu && (
        <button tabIndex={-1} className="popover-shade" aria-label="收起面板" onClick={() => setMenu('')} />
      )}
      <main inert={mobile || !!menu} ref={mainRef} className="main-scroll" id="workspace">
        <div className="topbar">
          <button
            ref={mobileTrigger}
            aria-controls="navigation"
            aria-expanded={mobile}
            aria-label="打开导航"
            className="mobile-btn"
            onClick={() => setMobile(true)}
          >
            <Menu size={22} />
          </button>
          <div className="crumb">
            {subLabel ? (
              <>
                <a href={'#' + path}>{rootLabel}</a>
                <b>/</b>
                <strong>{subLabel}</strong>
              </>
            ) : path === '/publish' ? (
              <>
                <a href="#/tasks">任务中心</a>
                <b>/</b>
                <strong>发布任务</strong>
              </>
            ) : ['/chat', '/workers'].includes(path) ? (
              <>
                <a href="#/">企业工作空间</a>
                <b>/</b>
                <strong>{rootLabel}</strong>
              </>
            ) : (
              rootLabel
            )}
          </div>
          <div className="head-tools">
            {staff && (
              <button
                className="alarm"
                title="待办与通知"
                aria-label="待办与通知"
                aria-expanded={menu === 'bell'}
                onClick={() => toggle('bell')}
              >
                <Bell size={17} />
                {unread > 0 && <i />}
              </button>
            )}
            <button
              className="company"
              aria-label={company}
              onClick={() => toggle('company')}
              aria-expanded={menu === 'company'}
            >
              <Building2 size={18} />
              <span>{company}</span>
              <ChevronDown size={18} />
            </button>
          </div>
        </div>
        <div className="workspace-inner">{children}</div>
      </main>
      {menu === 'bell' && (
        <section role="dialog" aria-modal="true" aria-label="待办与通知" className="popover bell-menu">
          <header className="section-head">
            <h2>待办与通知{unread ? ' (' + unread + ')' : ''}</h2>
            <button
              className="link"
              disabled={!unread}
              onClick={() => void commit({ type: 'notice.read' }, '已全部标为已读')}
            >
              全部已读
            </button>
          </header>
          {w.notices.slice(0, 5).map((n) => (
            <button
              className="bell-row"
              key={n.id}
              onClick={() => {
                void commit({ type: 'notice.read', id: n.id })
                setMenu('')
                go(n.url)
              }}
            >
              <span className={'read-dot' + (n.read ? ' read' : '')} />
              <span>
                <strong>{n.title}</strong>
                <small>{n.text}</small>
              </span>
              <time>{stamp(n.at)}</time>
            </button>
          ))}
          {!w.notices.length && <Empty />}
          <button
            className="menu-action"
            onClick={() => {
              setMenu('')
              go('/notifications')
            }}
          >
            查看全部
            <ChevronRight size={16} />
          </button>
        </section>
      )}
      {(menu === 'user' || menu === 'company') && (
        <section
          role="dialog"
          aria-modal="true"
          aria-label="企业菜单"
          className={'popover user-menu ' + (menu === 'user' ? 'user' : 'org')}
        >
          <strong>{company}</strong>
          <small>
            {admin} · {role} · {offline ? (trial ? '本机工作区' : '体验样例') : trial ? '企业内测' : '本机演示'}
          </small>
          <hr />
          {staff && (
            <>
              <div className="menu-label">工作台视图</div>
              {(['classic', 'trend'] as const).map((v, i) => (
                <button
                  className="menu-action"
                  key={v}
                  onClick={async () => {
                    if ((await commit({ type: 'dashboard', value: v })) !== null) {
                      setMenu('')
                      setMobile(false)
                      go('/')
                    }
                  }}
                >
                  {i ? <Layers3 size={16} /> : <PanelTop size={16} />}
                  {i ? '交付趋势' : '协作概览'}
                  {w.dashboard === v && <Check className="end" size={16} />}
                </button>
              ))}
              <hr />
              <a href="#/archive" className="menu-action" onClick={() => setMenu('')}>
                <Archive size={16} />
                归档记录
              </a>
              {role === '企业管理员' && (
                <a href="#/members" className="menu-action" onClick={() => setMenu('')}>
                  <UsersRound size={16} />
                  成员与权限
                </a>
              )}
              {trial && role === '企业管理员' && (
                <a href="#/accounts" className="menu-action" onClick={() => setMenu('')}>
                  <ShieldCheck size={16} />
                  账号管理
                </a>
              )}
            </>
          )}
          {offline && (
            <>
              <hr />
              {trial && role === '企业管理员' && (
                <button className="menu-action" disabled={saving} onClick={() => void saveBackup()}>
                  <HardDriveDownload size={16} />
                  {saving ? '正在备份…' : '备份工作区'}
                </button>
              )}
              <a href={offline.other} className="menu-action">
                <ArrowLeftRight size={16} />
                {trial ? '进入体验样例' : '返回本机工作区'}
              </a>
            </>
          )}
          {trial && (
            <>
              <button
                className="menu-action"
                onClick={() => {
                  setMenu('')
                  setPassword(true)
                }}
              >
                <KeyRound size={16} />
                修改密码
              </button>
              <button className="menu-action" onClick={() => void logout()}>
                <LogOut size={16} />
                退出登录
              </button>
            </>
          )}
        </section>
      )}
      {snapshot && (
        <Modal title="工作区已备份" close={() => setSnapshot(undefined)} width={510}>
          <p>
            已保存 {snapshot.summary.projects} 个项目、{snapshot.summary.tasks} 项任务、{snapshot.summary.files}{' '}
            个附件及账号数据。
          </p>
          <div className="offline-path" tabIndex={0}>
            {snapshot.file}
          </div>
          <small>可通过离线包内的「数据管理」打开备份目录或恢复数据。备份含业务资料，请妥善保管。</small>
        </Modal>
      )}
      {password && <PasswordForm close={() => setPassword(false)} />}
    </div>
  )
}

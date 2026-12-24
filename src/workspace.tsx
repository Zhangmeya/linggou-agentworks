import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react'
import { request, RequestError, expireSession, newRequestId } from './client'
import type { Command, Snapshot, Workspace, Attachment, Viewer } from '../domain/model.ts'

type Toast = (text: string, error?: boolean) => void
type ContextValue = {
  viewer: Viewer
  w: Workspace
  commit: (command: Command, success?: string) => Promise<string | null>
  toast: Toast
  busy: boolean
  reload: () => Promise<void>
}
const Context = createContext<ContextValue | null>(null)
export function useWorkspace() {
  const ctx = useContext(Context)
  if (!ctx) throw Error('工作区未加载')
  return ctx
}
export function go(path: string, replace = false) {
  if (replace) {
    history.replaceState(null, '', '#' + path)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else location.hash = path
}
const subscribe = (handler: () => void) => {
  window.addEventListener('hashchange', handler)
  return () => window.removeEventListener('hashchange', handler)
}
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const raw = hash.slice(1)
  const route = new URL(
    raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/',
    location.origin,
  )
  const [section = '', id = '', part = ''] = route.pathname.split('/').slice(1)
  return {
    section,
    id,
    part,
    path: route.pathname,
    params: route.searchParams,
    href: route.pathname + route.search,
  }
}
// Keep list filters and the current page in the hash so detail links can return to the same rows.
export function useListRoute() {
  const { params, path, href } = useRoute()
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    if (!('page' in patch)) next.delete('page')
    for (const [name, value] of Object.entries(patch)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    go(path + (next.size ? '?' + next.toString() : ''), true)
  }
  const routeFor = (target: string) =>
    href === path && !path.startsWith('/projects/') ? target : target + '?from=' + encodeURIComponent(href)
  return { params, update, routeFor }
}
export function listReturn(value: string | null, fallback: string) {
  return value && /^\/(?:tasks|projects(?:\/[a-zA-Z0-9_-]+)?)(?:\?[^#]*)?$/.test(value) ? value : fallback
}
export function downloadCSV(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((value) => {
          const text = String(value)
          const safe = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" + text : text
          return '"' + safe.replaceAll('"', '""') + '"'
        })
        .join(','),
    )
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = filename + '.csv'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export async function upload(file: File): Promise<Attachment> {
  if (/秘密|机密|绝密|内部|涉密|★\s*\d+\s*年/.test(file.webkitRelativePath || file.name))
    throw Error('请选择允许上传的非敏感文件')
  if (file.size > 50 * 1024 * 1024) throw Error('单个文件不能超过 50 MB')
  if (!file.size) throw Error('不能上传空文件')
  return request<Attachment>('files?name=' + encodeURIComponent(file.name), file)
}
export function WorkspaceProvider({ children, account }: { children: ReactNode; account?: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [fatal, setFatal] = useState('')
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState<{ text: string; error: boolean }>()
  const toast = useCallback((text: string, error = false) => setBanner({ text, error }), [])
  const locked = useRef(false)
  const uncertain = useRef<{ key: string; requestId: string } | null>(null)
  const events = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    if (banner) {
      const timer = setTimeout(() => setBanner(undefined), banner.error ? 5500 : 2600)
      return () => clearTimeout(timer)
    }
  }, [banner])
  const update = (next: Snapshot) =>
    setSnapshot((s) => {
      if (
        !s ||
        next.revision > s.revision ||
        (next.revision === s.revision && (next.preferencesRevision || 0) > (s.preferencesRevision || 0))
      )
        return next
      return s
    })
  const reload = useCallback(
    async (background = false) => {
      try {
        const result = await request<Snapshot>('workspace', undefined, { background })
        if (account && account !== result.viewer.id) return expireSession()
        update(result)
        setFatal('')
      } catch (e) {
        setFatal((e as Error).message)
      }
    },
    [account],
  )
  useEffect(() => {
    void reload()
    let active = false
    const interacted = () => {
      active = true
    }
    const interactions = ['pointerdown', 'keydown', 'input', 'wheel']
    for (const name of interactions) document.addEventListener(name, interacted, { passive: true, capture: true })
    const editing = () =>
      document.querySelector('.publish,.form-panel,.join,dialog[open] .field,dialog[open] .modal-actions')
    // Refresh idle views on a second local tab's changes. Keep open forms on
    // their original revision so conflicts are surfaced instead of overwritten.
    function refreshIdle() {
      if (locked.current || document.hidden || editing()) return
      void reload(true)
    }
    const poll = window.setInterval(() => {
      if (document.hidden || locked.current) return
      const background = !active
      active = false
      if (editing()) {
        void request<{ viewer?: Viewer }>('session', undefined, { background })
          .then((s) => {
            if (s.viewer?.id !== account) expireSession()
          })
          .catch(() => {})
      } else void reload(background)
    }, 30000)
    window.addEventListener('focus', refreshIdle)
    document.addEventListener('visibilitychange', refreshIdle)
    if ('BroadcastChannel' in window) {
      events.current = new BroadcastChannel('agentworks-update')
      events.current.onmessage = refreshIdle
    }
    return () => {
      window.clearInterval(poll)
      for (const name of interactions) document.removeEventListener(name, interacted, true)
      window.removeEventListener('focus', refreshIdle)
      document.removeEventListener('visibilitychange', refreshIdle)
      events.current?.close()
      events.current = null
    }
  }, [reload, account])
  const commit = useCallback(
    async (command: Command, success?: string): Promise<string | null> => {
      if (locked.current || !snapshot) return null
      locked.current = true
      setBusy(true)
      try {
        const key = JSON.stringify(command)
        const requestId = uncertain.current?.key === key ? uncertain.current.requestId : newRequestId()
        const send = () => request<Snapshot>('command', { revision: snapshot.revision, command, requestId })
        uncertain.current = { key, requestId }
        const body = await send().catch(async (e) => {
          if (!(e instanceof RequestError) || e.status !== 0) throw e
          await new Promise((resolve) => setTimeout(resolve, 350))
          return send()
        })
        uncertain.current = null
        if (body.viewer.id !== account) {
          expireSession()
          return null
        }
        setFatal('')
        update(body)
        events.current?.postMessage(body.revision)
        if (success) toast(success)
        return body.id ?? ''
      } catch (e) {
        if (e instanceof RequestError && e.status !== 0) uncertain.current = null
        if (e instanceof RequestError && e.status === 409) await reload()
        toast((e as Error).message, true)
        return null
      } finally {
        locked.current = false
        setBusy(false)
      }
    },
    [snapshot, reload, toast, account],
  )
  if (!snapshot)
    return (
      <div className="splash">
        <img src="/brand.svg" width="64" alt="灵构智能" />
        <h2>AgentWorks</h2>
        <p>{fatal || '正在加载企业交付空间…'}</p>
        {fatal && (
          <button className="btn primary" onClick={() => void reload()}>
            <RefreshCw size={15} />
            重新连接
          </button>
        )}
      </div>
    )
  return (
    <Context.Provider value={{ viewer: snapshot.viewer, w: snapshot.data, commit, toast, busy, reload }}>
      {fatal && (
        <div className="offline-notice" role="alert">
          同步中断，正在显示上次加载的数据。
          <button className="link" onClick={() => void reload()}>
            重新连接
          </button>
        </div>
      )}
      {children}
      {banner &&
        createPortal(
          <div className={'toast' + (banner.error ? ' error' : '')} role={banner.error ? 'alert' : 'status'}>
            {banner.error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
            <span>{banner.text}</span>
            <button aria-label="关闭提示" onClick={() => setBanner(undefined)}>
              <X size={14} />
            </button>
          </div>,
          banner.error ? document.querySelector('dialog[open]') || document.body : document.body,
        )}
    </Context.Provider>
  )
}

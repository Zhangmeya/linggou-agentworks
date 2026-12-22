import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react'
import type { Command, Snapshot, Workspace, Attachment } from '../domain/model.ts'

type Toast = (text: string, error?: boolean) => void
type ContextValue = {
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
  const route = new URL(hash.slice(1) || '/', location.origin)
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
  const res = await fetch('/api/files?name=' + encodeURIComponent(file.name), {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': 'application/octet-stream' },
  })
  const body = await res.json()
  if (!res.ok) throw Error(body.error || '文件上传失败')
  return body
}
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [fatal, setFatal] = useState('')
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState<{ text: string; error: boolean }>()
  const toast = useCallback((text: string, error = false) => setBanner({ text, error }), [])
  const locked = useRef(false)
  const events = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    if (banner) {
      const timer = setTimeout(() => setBanner(undefined), banner.error ? 5500 : 2600)
      return () => clearTimeout(timer)
    }
  }, [banner])
  const update = (next: Snapshot) => setSnapshot((s) => (s && s.revision >= next.revision ? s : next))
  const reload = useCallback(async () => {
    try {
      const r = await fetch('/api/workspace', { cache: 'no-store' })
      if (!r.ok) throw Error('读取失败')
      update(await r.json())
      setFatal('')
    } catch {
      setFatal('无法连接本机工作区。请确认灵构智能服务正在运行。')
    }
  }, [])
  useEffect(() => {
    void reload()
    // Refresh idle views on a second local tab's changes. Keep open forms on
    // their original revision so conflicts are surfaced instead of overwritten.
    function refreshIdle() {
      if (
        locked.current ||
        document.hidden ||
        document.querySelector('.publish,.form-panel,.join,dialog[open] .field,dialog[open] .modal-actions')
      )
        return
      void reload()
    }
    window.addEventListener('focus', refreshIdle)
    document.addEventListener('visibilitychange', refreshIdle)
    if ('BroadcastChannel' in window) {
      events.current = new BroadcastChannel('agentworks-update')
      events.current.onmessage = refreshIdle
    }
    return () => {
      window.removeEventListener('focus', refreshIdle)
      document.removeEventListener('visibilitychange', refreshIdle)
      events.current?.close()
      events.current = null
    }
  }, [reload])
  const commit = useCallback(
    async (command: Command, success?: string): Promise<string | null> => {
      if (locked.current || !snapshot) return null
      locked.current = true
      setBusy(true)
      try {
        const r = await fetch('/api/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: snapshot.revision, command }),
        })
        const body = await r.json()
        if (!r.ok) {
          if (r.status === 409) await reload()
          toast(body.error || '保存失败，请重试', true)
          return null
        }
        update(body)
        events.current?.postMessage(body.revision)
        if (success) toast(success)
        return body.id ?? ''
      } catch {
        toast('连接中断，未能确认保存结果。请检查本机服务后刷新。', true)
        return null
      } finally {
        locked.current = false
        setBusy(false)
      }
    },
    [snapshot, reload, toast],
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
    <Context.Provider value={{ w: snapshot.data, commit, toast, busy, reload }}>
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

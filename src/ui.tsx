import { useEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode, FormEvent, SelectHTMLAttributes } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Inbox,
  List,
  Paperclip,
  Plus,
  Search,
  X,
} from 'lucide-react'
import type { Attachment, Role } from '../domain/model.ts'
import { go, upload, useWorkspace } from './workspace'
import { expireSession } from './client'

type Contents = { children: ReactNode }
type Click = () => void
export function Button({
  children,
  tone = 'default',
  size = '',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'default' | 'primary' | 'blue' | 'danger' | 'text' | 'soft'
  size?: 'sm' | 'xs' | 'lg' | ''
}) {
  return (
    <button type="button" className={['btn', tone, size, className].join(' ')} {...props}>
      {children}
    </button>
  )
}
export function AddButton({
  children,
  onClick,
  light = false,
}: {
  children: ReactNode
  onClick: Click
  light?: boolean
}) {
  return (
    <Button tone={light ? 'default' : 'primary'} onClick={onClick}>
      <Plus size={15} />
      {children}
    </Button>
  )
}
export function More({ onClick, label = '查看全部' }: { onClick: Click; label?: string }) {
  return (
    <button className="more" onClick={onClick}>
      {label}
      <ChevronRight size={16} />
    </button>
  )
}
export function PageTitle({
  title,
  sub,
  back,
  actions,
}: {
  title: ReactNode
  sub?: ReactNode
  back?: string | Click
  actions?: ReactNode
}) {
  return (
    <header className="page-title">
      {back && (
        <button aria-label="返回" className="go-back" onClick={typeof back === 'string' ? () => go(back) : back}>
          <ChevronLeft size={21} />
        </button>
      )}
      <div className="page-title-body">
        <h1>{title}</h1>
        {sub && <div className="subtitle">{sub}</div>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  )
}
export function Panel({
  children,
  title,
  extra,
  className = '',
}: Contents & { title?: ReactNode; extra?: ReactNode; className?: string }) {
  return (
    <section className={'panel ' + className}>
      {(title || extra) && (
        <div className="section-head">
          <h2>{title}</h2>
          {extra}
        </div>
      )}
      {children}
    </section>
  )
}
export function Stats({
  items,
}: {
  items: { label: string; value: ReactNode; icon?: ReactNode; onClick?: Click }[]
}) {
  return (
    <div className="stats">
      {items.map((it) => (
        <button
          className={
            'stat' +
            (typeof it.value === 'string' && it.value.startsWith('¥')
              ? ' amount-stat' + (it.value.length >= 13 ? ' wide-amount' : '')
              : '')
          }
          key={it.label}
          onClick={it.onClick}
          disabled={!it.onClick}
        >
          {it.icon && <span className="stat-ico">{it.icon}</span>}
          <span>{it.label}</span>
          <b>{it.value}</b>
        </button>
      ))}
    </div>
  )
}
export function Tabs({ tabs, value, onChange }: { tabs: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button
          type="button"
          key={t}
          className={t === value ? 'selected' : ''}
          aria-pressed={t === value}
          onClick={() => onChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (q: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        type="search"
        value={value}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  )
}
export function Choice({
  value,
  onChange,
  items,
  placeholder,
  options,
  ...attrs
}: {
  value: string
  onChange: (v: string) => void
  items?: readonly string[]
  placeholder?: string
  options?: [string, string][]
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  return (
    <span className={'choice ' + (!value ? 'placeholder' : '')}>
      <select
        aria-label={placeholder || undefined}
        {...attrs}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {items?.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
        {options?.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown size={17} />
    </span>
  )
}
export function SwitchView({ board, onChange }: { board: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="view-switch">
      <button
        type="button"
        className={!board ? 'on' : ''}
        aria-pressed={!board}
        aria-label="列表视图"
        title="列表视图"
        onClick={() => onChange(false)}
      >
        <List size={18} />
      </button>
      <button
        type="button"
        className={board ? 'on' : ''}
        aria-pressed={board}
        aria-label="看板视图"
        title="看板视图"
        onClick={() => onChange(true)}
      >
        <Columns3 size={17} />
      </button>
    </div>
  )
}
export function Field({
  label,
  required,
  full,
  children,
}: {
  label: string
  required?: boolean
  full?: boolean
  children: ReactNode
}) {
  return (
    <label className={'field' + (full ? ' full' : '')}>
      <span className="label">
        {label}
        {required && <i> *</i>}
      </span>
      {children}
    </label>
  )
}
export function Empty({ children = '暂无符合条件的记录', action }: { children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={34} strokeWidth={1.35} />
      <span>{children}</span>
      {action}
    </div>
  )
}
export function Modal({
  title,
  children,
  close,
  save,
  submit = '保存',
  width = 600,
  danger = false,
  footer,
  record,
}: Contents & {
  title: ReactNode
  close: Click
  save?: Click
  submit?: string
  width?: number
  danger?: boolean
  footer?: ReactNode
  record?: unknown
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { busy } = useWorkspace()
  const [original] = useState(() => JSON.stringify(record))
  const changed = original !== JSON.stringify(record)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!busy && !changed) save?.()
  }
  return (
    <dialog
      className="modal"
      ref={dialog}
      aria-label={typeof title === 'string' ? title : '详情'}
      style={{ width }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <form className="modal-inner" onSubmit={onSubmit}>
        <header className="section-head">
          <h2>{title}</h2>
          <button type="button" className="plain-icon" aria-label="关闭" onClick={close}>
            <X size={21} />
          </button>
        </header>
        <div className="modal-body">
          {children}
          {changed && (
            <p className="form-error" role="alert">
              这条记录已在其他页面更新。请保留需要的内容，关闭后重新打开，核对最新记录。
            </p>
          )}
        </div>
        {footer ??
          (save && (
            <footer className="modal-actions">
              <Button onClick={close}>取消</Button>
              <Button type="submit" tone={danger ? 'danger' : 'primary'} disabled={busy || changed}>
                {submit}
              </Button>
            </footer>
          ))}
      </form>
    </dialog>
  )
}
export function Confirm({
  title,
  children,
  close,
  confirm,
  submit = '确定',
  danger = false,
}: Contents & { title: string; close: Click; confirm: Click; submit?: string; danger?: boolean }) {
  return (
    <Modal title={title} close={close} save={confirm} submit={submit} danger={danger} width={448}>
      <div className="explain">{children}</div>
    </Modal>
  )
}
export function Badge({ children, color = '', fill = false }: Contents & { color?: string; fill?: boolean }) {
  const long = typeof children === 'string' && children.length > 7
  return (
    <span
      className={'badge ' + color + (fill ? ' solid' : '') + (long ? ' long-badge' : '')}
      title={long ? children : undefined}
    >
      {children}
    </span>
  )
}
export function Group({ value }: { value: string }) {
  if (!value) return <>—</>
  return (
    <Badge
      fill
      color={
        ({ 运营商: 'green', 军工: 'blue', 政企: 'orange', 设计组: 'purple' } as Record<string, string>)[value] ||
        'cyan'
      }
    >
      {value}
    </Badge>
  )
}
export function Status({ value }: { value: string }) {
  return (
    <Badge
      color={
        ['进行中', '招募中', '验收中'].includes(value)
          ? 'blue'
          : value === '已完成'
            ? 'green'
            : value === '待付款'
              ? 'orange'
              : ''
      }
    >
      {value}
    </Badge>
  )
}
export function Avatar({
  index = 0,
  size = 40,
  image,
  alt = '',
}: {
  index?: number
  size?: number
  image?: string
  alt?: string
}) {
  if (image)
    return <img className="avatar" width={size} height={size} src={'/api/files/' + image + '?avatar'} alt={alt} />
  const hair = ['#374568', '#41496a', '#27365a', '#202b53', '#2f3c62', '#404d78', '#6ba8e2', '#2e3a60'][index % 8]
  const female = [1, 4, 5, 7].includes(index)
  return (
    <svg
      className="avatar"
      role="img"
      aria-label={alt || '角色头像'}
      viewBox="0 0 48 48"
      width={size}
      height={size}
    >
      <rect width="48" height="48" rx="24" fill={index % 2 ? '#eef1ff' : '#e4edff'} />
      {index === 1 && <circle cx="24" cy="8" r="6" fill={hair} />}
      <path
        fill={hair}
        d={
          female
            ? index === 1
              ? 'M11 23Q9 8 24 7Q39 7 37 23L35 30H14Z'
              : 'M10 22Q10 5 24 5Q38 5 38 22L42 35Q25 45 6 35Z'
            : 'M12 22Q8 11 14 10Q14 4 23 6Q34 3 35 11Q39 14 36 22Z'
        }
      />
      <path fill={index === 6 ? '#548cd3' : '#b6cdee'} d="M3 50Q4 36 18 34L30 34Q44 36 45 50Z" />
      <path fill="#fff" d="M16 35L20 32H28L32 35L29 42L24 38L19 42Z" />
      <path fill="#f6ddce" d="M20 29H28V35L24 38L20 35Z" />
      <path
        fill="#ffeadb"
        d="M13 21Q10 19 11 23Q11 26 14 26C17 36 31 36 34 26Q38 26 37 22Q37 19 35 21L34 14Q27 12 22 10Q18 16 14 16Z"
      />
      <path
        fill={hair}
        d={
          female
            ? 'M12 23Q10 9 22 8Q37 7 36 22Q28 19 23 12Q18 19 12 20'
            : 'M12 20L12 11 17 8 32 9 36 15 34 22 32 15Q24 17 16 14L14 22Z'
        }
      />
      {index === 2 && (
        <path d="M13 20H22V24H15ZM26 20H35L33 24H26ZM22 21H26" stroke="#40517c" strokeWidth="1.3" fill="none" />
      )}
      {index === 5 && (
        <path
          d="M10 22Q11 4 24 5Q38 4 38 22M10 21V26M38 21V26L31 29"
          fill="none"
          stroke="#75a7f6"
          strokeWidth="3"
        />
      )}
      {index === 6 && <path fill="#92bafa" d="M10 17Q10 3 24 5Q36 6 35 17L41 20H21Z" />}
    </svg>
  )
}
export function RoleAvatar({ role, size = 40 }: { role?: Role; size?: number }) {
  return <Avatar index={role?.avatar} image={role?.image} size={size} alt={role?.name} />
}
function AttachmentLink({ file }: { file: Attachment }) {
  const { toast } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const href = '/api/files/' + encodeURIComponent(file.id)
  async function download() {
    if (busy) return
    setBusy(true)
    try {
      const response = await fetch(href, {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      })
      if (response.status === 401) return expireSession()
      if (!response.ok) {
        const failure = (await response.json().catch(() => null)) as { error?: string } | null
        toast(failure?.error || '暂时无法下载附件，请稍后再试', true)
        return
      }
      const body = await response.blob()
      if (body.size !== file.size || body.type !== 'application/octet-stream') {
        toast('附件内容不完整，请重新下载', true)
        return
      }
      const link = document.createElement('a')
      link.download = file.name
      link.href = URL.createObjectURL(body)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch {
      toast('下载中断，请检查网络后重试', true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <a
      href={href}
      download={file.name}
      aria-busy={busy}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        void download()
      }}
    >
      <Paperclip size={13} />
      {busy ? '正在下载…' : file.name}
    </a>
  )
}
export function AttachmentList({ value, remove }: { value: Attachment[]; remove?: (id: string) => void }) {
  return (
    <div className="attachments">
      {value.map((file) => (
        <span key={file.id}>
          <AttachmentLink file={file} />
          {remove && (
            <button type="button" aria-label={'移除 ' + file.name} onClick={() => remove(file.id)}>
              <X size={14} />
            </button>
          )}
        </span>
      ))}
    </div>
  )
}
export function Files({
  value,
  onChange,
  setBusy,
  title = '附件上传',
}: {
  value: Attachment[]
  onChange: (files: Attachment[]) => void
  setBusy?: (v: boolean) => void
  title?: string
}) {
  const { toast } = useWorkspace()
  const [sending, setSending] = useState(false)
  const [drag, setDrag] = useState(false)
  async function pick(files: FileList | null) {
    if (!files?.length || sending) return
    if (files.length + value.length > 20) return toast('最多上传 20 个文件', true)
    setSending(true)
    setBusy?.(true)
    const next = [...value]
    try {
      for (const file of Array.from(files)) next.push(await upload(file))
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      onChange(next)
      setSending(false)
      setBusy?.(false)
    }
  }
  return (
    <div className="files">
      <div className="section-head">
        <h2>{title}</h2>
        <small>{value.length} 个附件</small>
      </div>
      <label
        className={'dropzone' + (drag ? ' drag' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          void pick(e.dataTransfer.files)
        }}
      >
        <input
          type="file"
          aria-label="上传文件"
          multiple
          disabled={sending}
          onChange={(e) => {
            void pick(e.target.files)
            e.target.value = ''
          }}
        />
        <Plus size={24} />
        <strong>{sending ? '上传中…' : '上传文件'}</strong>
        <small>点击选择文件或拖拽到此处 · 多文件 · 单个最大 50MB</small>
      </label>
      <AttachmentList
        value={value}
        remove={sending ? undefined : (id) => onChange(value.filter((f) => f.id !== id))}
      />
    </div>
  )
}
export function Skills({
  value,
  onChange,
  items,
}: {
  value: string[]
  onChange: (v: string[]) => void
  items: string[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function close(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])
  return (
    <div className="multiselect" ref={ref}>
      <button type="button" className="multi-button" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{value.join(' / ') || '选择技能标签，最多10个'}</span>
        <ChevronDown size={17} />
      </button>
      {open && (
        <div className="multi-options">
          {[...new Set([...items, ...value])].map((it) => (
            <button
              type="button"
              disabled={value.length >= 10 && !value.includes(it)}
              className={value.includes(it) ? 'chosen' : ''}
              key={it}
              onClick={() => onChange(value.includes(it) ? value.filter((n) => n !== it) : [...value, it])}
            >
              {it}
              {!items.includes(it) && '（已失效，点击移除）'}
            </button>
          ))}
          <button type="button" onClick={() => setOpen(false)}>
            完成
          </button>
        </div>
      )}
    </div>
  )
}

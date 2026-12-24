import type { Viewer } from '../domain/model.ts'

type Offline = { other: string; setup: boolean }
type Session = {
  offline?: Offline
  intranet?: boolean
  mode: 'trial' | 'demo'
  company: string
  viewer?: Viewer
  csrf?: string
}
let current: Session | undefined
export const intranetMode = () => current?.intranet === true
export function newRequestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // getRandomValues is available on a private network HTTP page as well.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
export function offlineInfo() {
  return current?.offline && { ...current.offline, sample: current.mode === 'demo' }
}
export class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const signalName = 'aw-session-changed'
export function expireSession() {
  current = undefined
  window.dispatchEvent(new Event(signalName))
}
export function observeSession(refresh: () => void) {
  window.addEventListener(signalName, refresh)
  return () => window.removeEventListener(signalName, refresh)
}
export function csrfHeaders(): Record<string, string> {
  return current?.csrf ? { 'X-AW-CSRF': current.csrf } : {}
}
export async function request<T>(
  path: string,
  body?: unknown,
  options: { background?: boolean; auth?: boolean; timeout?: number } = {},
): Promise<T> {
  const file = typeof File !== 'undefined' && body instanceof File
  const write = body !== undefined
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      cache: 'no-store',
      method: write ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: {
        ...(write
          ? { 'Content-Type': file ? 'application/octet-stream' : 'application/json', ...csrfHeaders() }
          : {}),
        ...(options.background ? { 'X-AW-Background': '1' } : {}),
      },
      body: file ? body : write ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(options.timeout ?? (file ? 120000 : 30000)),
    })
  } catch {
    throw new RequestError(
      0,
      write ? '连接中断，无法确认提交结果，请刷新核对后再试。' : '暂时无法连接工作区，请检查网络和服务状态。',
    )
  }
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    if (
      (response.status === 401 || (response.status === 403 && result?.error?.includes('登录状态'))) &&
      !options.auth
    )
      expireSession()
    throw new RequestError(response.status, result?.error || '请求未完成，请稍后再试')
  }
  if (!result) throw new RequestError(0, '服务未返回有效数据，请确认访问地址')
  return result as T
}
export async function session() {
  current = await request<Session>('session', undefined, { auth: true })
  return current
}
export function clearForms() {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith('aw-publish-')) sessionStorage.removeItem(key)
  } catch {}
}
export async function signOut(keepLink = false) {
  await request('logout', {})
  clearForms()
  if (!keepLink) history.replaceState(null, '', '#/')
  broadcast('logout')
}
export function broadcast(event = 'updated') {
  if ('BroadcastChannel' in window) {
    const channel = new BroadcastChannel('aw-authentication')
    channel.postMessage(event)
    channel.close()
  }
  expireSession()
}
export async function authenticate(
  action: 'login' | 'register' | 'password' | 'offline/setup',
  body: object,
  keepLink = false,
) {
  await request(action, body, { auth: true })
  if (!keepLink && action !== 'password') history.replaceState(null, '', '#/')
  broadcast()
}

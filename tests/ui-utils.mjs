import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { makeServer } from '../server/http.mjs'
import { directory } from './trial-utils.mjs'

// Exercise the real React components with an in-memory DOM and the real HTTP API.
// Only platform facilities (navigation, cookies, modal layout, clipboard and downloads) are supplied here.
const originalFetch = globalThis.fetch
let bundle,
  run = 0
async function appModule() {
  if (!bundle) {
    const outfile = resolve(directory('ui-'), 'main.mjs')
    await build({
      entryPoints: ['src/main.tsx'],
      outfile,
      bundle: true,
      jsx: 'automatic',
      format: 'esm',
      platform: 'node',
      external: ['react', 'react-dom', 'lucide-react'],
      loader: { '.css': 'empty' },
    })
    bundle = pathToFileURL(outfile).href
  }
  return import(bundle + '?view=' + ++run)
}
export async function demo(ctx) {
  const server = makeServer({ folder: directory('view-'), dist: resolve('dist') })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  ctx.after(() => new Promise((done) => server.close(done)))
  return { base: 'http://127.0.0.1:' + server.address().port }
}
export async function view(ctx, app, route = '/') {
  const { base } = app
  const dom = new JSDOM(
    '<!doctype html><html lang="zh-CN"><head></head><body><div id="root"></div></body></html>',
    { url: base + '/#' + route, pretendToBeVisual: true },
  )
  const win = dom.window
  const doc = win.document
  const saved = new Map()
  const errors = []
  win.addEventListener('error', (ev) => errors.push(ev.message))
  function provide(key, value) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  }
  for (const key of [
    'window',
    'document',
    'HTMLElement',
    'HTMLInputElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'HashChangeEvent',
    'location',
    'history',
    'navigator',
    'localStorage',
    'sessionStorage',
    'getComputedStyle',
    'MutationObserver',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ])
    provide(key, win[key])
  win.HTMLElement.prototype.scrollIntoView = win.HTMLElement.prototype.scrollTo = () => {}
  win.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  win.HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  let cookie = '',
    clipboard = ''
  const downloads = []
  const click = win.HTMLAnchorElement.prototype.click
  win.HTMLAnchorElement.prototype.click = function () {
    if (this.download) downloads.push({ file: this.download, url: this.href })
    else click.call(this)
  }
  Object.defineProperty(win.navigator, 'clipboard', {
    value: {
      writeText: async (value) => {
        clipboard = value
      },
    },
  })
  provide('fetch', (input, options = {}) => {
    const url = new URL(input, base)
    assert.equal(url.origin, base)
    const method = options.method || 'GET'
    const headers = new Headers(options.headers)
    if (method === 'POST') headers.set('Origin', base)
    if (cookie) headers.set('Cookie', cookie)
    return originalFetch(url, { ...options, headers }).then((r) => {
      const set = r.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      return r
    })
  })
  const { fireEvent } = await import('@testing-library/react')
  const { root } = await appModule()
  ctx.after(async () => {
    root.unmount()
    await delay(20)
    win.close()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
    assert.deepEqual(errors, [])
  })
  const find = (css, scope = doc) => scope.querySelector(css)
  const all = (css, scope = doc) => [...scope.querySelectorAll(css)]
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim()
  const label = (node) => clean(node?.getAttribute('aria-label') || node?.textContent)
  const match = (value, test) => (test instanceof RegExp ? test.test(value) : value === test)
  const buttons = (name, scope = doc) => all('button', scope).filter((b) => match(label(b), name))
  const field = (name, scope = doc) => {
    const box = all('label.field', scope).find((b) => match(label(find('.label', b)).replace(/\s*\*$/, ''), name))
    return box && find('input,textarea,select', box)
  }
  const feedback = () =>
    clean(find('dialog[open] [role=alert],.toast.error,.form-error,.offline-notice')?.textContent)
  const info = () => location.hash.slice(0, 100) + ' ' + label(find('h1')) + ' ' + feedback()
  const wait = async (predicate, note = '', timeout = 7000) => {
    const until = Date.now() + timeout
    do {
      const result = predicate()
      if (result) return result
      if (errors.length) assert.fail(errors.join('\n'))
      await delay(15)
    } while (Date.now() <= until)
    assert.fail('等待 ' + note + ' 超时 ' + info())
  }
  const see = (css, contains) =>
    wait(
      () => {
        const el = find(css)
        return el && (!contains || clean(el.textContent).includes(contains)) && el
      },
      css + ' ' + (contains || ''),
    )
  const text = (value, scope = doc) => wait(() => clean(scope.textContent).includes(value), value)
  const press = (target, scope = doc) => {
    const btn = typeof target === 'string' || target instanceof RegExp ? buttons(target, scope)[0] : target
    if (!btn)
      assert.fail(
        '未找到按钮 ' +
          target +
          ' ' +
          info() +
          ' 当前按钮 ' +
          all('button', scope).map(label).join(' / ').slice(-450),
      )
    assert.equal(!!btn.disabled, false, '不可点击 ' + label(btn) + ' ' + info())
    fireEvent.click(btn)
  }
  const set = (target, value, scope = doc) => {
    const input = typeof target === 'string' || target instanceof RegExp ? field(target, scope) : target
    assert.ok(input, '缺少输入项 ' + target + ' ' + info())
    assert.ok(!input.disabled, '字段不可编辑 ' + target)
    fireEvent.change(input, { target: { value: String(value) } })
    assert.equal(input.value, String(value), '字段未能保持值 ' + target)
  }
  const goto = async (path, selector, contains) => {
    win.location.hash = path
    if (selector) await see(selector, contains)
    else await delay(30)
  }
  const dialog = () => find('dialog[open]')
  const modal = (title) => wait(() => dialog() && label(dialog()) === title && dialog(), title)
  const close = async (name = '关闭') => {
    press(name, dialog())
    await wait(() => !dialog(), '弹窗关闭')
  }
  const state = async () => (await originalFetch(base + '/api/workspace', { headers: { Cookie: cookie } })).json()
  const download = async () => {
    const item = downloads.at(-1)
    assert.ok(item)
    return { file: item.file, body: await (await originalFetch(item.url)).text() }
  }
  return {
    doc,
    find,
    all,
    label,
    buttons,
    field,
    wait,
    see,
    text,
    press,
    set,
    goto,
    dialog,
    modal,
    close,
    state,
    fireEvent,
    clipboard: () => clipboard,
    download,
  }
}

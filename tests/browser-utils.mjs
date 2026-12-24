import { chromium, firefox, webkit, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { service, tmp, output, owner, manage } from './runtime-utils.mjs'
import { offlineService } from './offline-utils.mjs'

export const btn = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
export const field = (p, name) =>
  p
    .locator('label.field')
    .filter({ has: p.locator('span.label').filter({ hasText: name }) })
    .locator('input,select,textarea')
    .first()
export const visit = async (p, base, path, selector = 'h1') => {
  await p.goto(base + '/#' + path, { waitUntil: 'domcontentloaded' })
  await expect(p.locator(selector).first()).toBeVisible()
}
export async function runBrowser(title, execute, mode = 'demo', samples = false) {
  const engine = process.env.AW_ENGINE || 'chromium'
  const launcher = { chromium, edge: chromium, firefox, webkit }[engine]
  assert.ok(launcher, '浏览器类型无效')
  const offline = process.env.AW_TEST_OFFLINE === '1'
  const intranet = process.env.AW_TEST_LAN === '1'
  assert.ok(!intranet || (!offline && mode === 'trial'), '内网测试仅适用于独立内测版')
  const files = resolve(
    'test-results',
    intranet
      ? 'intranet-' + engine
      : offline
        ? 'offline-' + engine
        : engine === 'chromium'
          ? 'visual'
          : 'visual-' + engine,
    title,
  )
  mkdirSync(files, { recursive: true })
  const folder = tmp(offline ? '离线 浏览器测试-' : 'pw-data-')
  const admin = owner()
  if (mode === 'trial' && !offline)
    await manage(
      output,
      folder,
      [
        'init',
        '--username',
        admin.username,
        '--name',
        admin.name,
        '--company',
        admin.company,
        ...(samples ? ['--samples'] : []),
      ],
      admin.password,
    )
  const active = intranet
    ? await (await import('./intranet-utils.mjs')).intranetFixture(output, folder)
    : offline
      ? await offlineService(folder)
      : await service(output, folder, mode)
  const { stop, ready, sample } = active
  const base = offline && mode === 'demo' ? sample : active.base
  let browser
  const issues = []
  const screens = []
  const audit = !!process.env.AW_A11Y
  const accessibility = []
  try {
    browser = await launcher.launch({
      headless: true,
      proxy: active.proxy,
      channel: engine === 'edge' ? 'msedge' : undefined,
      executablePath: engine === 'chromium' ? process.env.AW_BROWSER || undefined : undefined,
    })
    async function page(width = 1500, height = 920, options = {}) {
      const context = await browser.newContext({
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
        viewport: { width, height },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        acceptDownloads: true,
        ...options,
      })
      await context.route('**/*', (route) => {
        const origin = new URL(route.request().url()).origin
        if (origin === base || (offline && (origin === sample || origin === active.base))) return route.continue()
        issues.push('试图访问站外内容')
        return route.abort()
      })
      if (audit) await context.addInitScript({ path: resolve('node_modules/axe-core/axe.min.js') })
      const p = await context.newPage()
      p.setDefaultTimeout(8000)
      p.on('pageerror', (err) => issues.push(err.message))
      p.on('console', (msg) => {
        if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) issues.push(msg.text())
      })
      p.on('response', (r) => {
        if (r.status() >= 400 && !r.url().startsWith(base + '/api/')) issues.push(r.status() + ' ' + r.url())
      })
      return p
    }
    async function capture(p, id) {
      await p.mouse.move(1, 1)
      const toast = p.locator('.toast:not(.error)')
      if (await toast.count()) {
        if (!(await p.locator('dialog[open]').count()))
          await toast
            .getByRole('button', { name: '关闭提示' })
            .click({ timeout: 550 })
            .catch(() => {})
        await toast.waitFor({ state: 'hidden', timeout: 5000 })
      }
      await expect(p.locator('.toast.error')).toHaveCount(0)
      await p.evaluate(() => document.fonts.ready)
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const metrics = await p.evaluate(() => {
        const selectors =
          'html, body, .shell, main, .workspace-inner, .dashboard, .head-tools, .stat, .panel, .modal, .modal-inner, .main-scroll, .form-panel, .form-footer, .form-grid, .stage, .wizard-tabs, .candidates, .profile-cell,.balance-card,.access,.access-wrap,.access-panel,.priority,.template-options,.role-choices,.worker-tasks'
        const oversize = [...document.querySelectorAll(selectors)]
          .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
          .map((el) => (el.className || el.nodeName) + '+' + (el.scrollWidth - el.clientWidth))
        const tables = [...document.querySelectorAll('.table-wrap')].map((el) => el.scrollWidth - el.clientWidth)
        const workspace = document.querySelector('#workspace')
        return { width: innerWidth, height: innerHeight, oversize, tables, scrollHeight: workspace?.scrollHeight }
      })
      screens.push({ id, ...metrics })
      if (audit) {
        const { check } = await import('./axe.mjs')
        const findings = await check(p)
        accessibility.push({ id, issues: findings })
        if (findings.length) issues.push(id + ' ' + findings.map((f) => f.id).join('/'))
      }
      if (metrics.oversize.length) issues.push(id + ' ' + metrics.oversize.join(', '))
      if (metrics.width >= 1280 && metrics.tables.some((n) => n > 2))
        issues.push(id + ' 表格横向溢出 ' + metrics.tables.join(','))
      await p.screenshot({
        path: join(files, id + '.png'),
        animations: 'disabled',
        caret: 'hide',
        maskColor: '#dbe5f3',
        mask: [
          p.locator(
            'input[type=password]:not(:placeholder-shown), .access input[autocomplete$="password"]:not(:placeholder-shown), .no-capture',
          ),
          ...(mode === 'trial' ? [p.locator('.invite-line input, .invite-line strong, .invite-text')] : []),
        ],
      })
    }
    if (offline && mode === 'trial') {
      const { provisionOffline } = await import('./offline-setup.mjs')
      await provisionOffline({ base, sample, admin, page, capture, folder })
    }
    await execute({ base, page, capture, admin, files, browser, intranet })
    if (audit) writeFileSync(join(files, 'audit.json'), JSON.stringify(accessibility, null, 2))
    const summary = { version: ready.version, browser: browser.version(), screens, issues }
    writeFileSync(join(files, 'check.json'), JSON.stringify(summary, null, 2))
    console.log(title, engine + ' ' + browser.version(), screens.length + ' 张页面检查', files)
    assert.deepEqual(issues, [])
  } finally {
    await browser?.close()
    await stop()
  }
}

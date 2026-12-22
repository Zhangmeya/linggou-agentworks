import { chromium, expect } from '@playwright/test'
import { createServer, get } from 'node:https'
import { request } from 'node:http'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { btn, field, visit } from './browser-utils.mjs'
import { tmp, owner, output, manage, service } from './runtime-utils.mjs'

const folder = tmp('proxy-')
const admin = owner()
const key = join(folder, 'private.pem')
const cert = join(folder, 'cert.pem')
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-sha256',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-keyout',
    key,
    '-out',
    cert,
  ],
  { windowsHide: true, stdio: 'pipe' },
)
const identity = { key: readFileSync(key), cert: readFileSync(cert) }
unlinkSync(key)
unlinkSync(cert)
let backend, browser
const issues = []
const proxy = createServer(identity, (req, res) => {
  const upstream = request(
    backend.base + req.url,
    { method: req.method, headers: { ...req.headers, 'x-forwarded-proto': 'https' } },
    (reply) => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.pipe(res)
    },
  )
  upstream.on('error', () => res.destroy())
  req.pipe(upstream)
})
proxy.listen(0, '127.0.0.1')
await once(proxy, 'listening')
try {
  const origin = 'https://127.0.0.1:' + proxy.address().port
  await manage(
    output,
    folder,
    ['init', '--username', admin.username, '--name', admin.name, '--company', admin.company, '--samples'],
    admin.password,
  )
  backend = await service(output, folder, 'trial', origin)
  await new Promise((resolve, reject) => {
    get(origin + '/api/ready', { ca: identity.cert }, (res) => {
      try {
        assert.equal(res.statusCode, 200)
        assert.ok(res.socket.authorized)
        res.resume()
        resolve()
      } catch (e) {
        reject(e)
      }
    }).on('error', reject)
  })
  assert.equal((await fetch(backend.base + '/')).status, 403)
  browser = await chromium.launch({ headless: true, executablePath: process.env.AW_BROWSER || undefined })
  // The test certificate exists only in memory and is verified above. Trust it only inside this loopback context.
  const context = await browser.newContext({
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 900 },
  })
  await context.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    issues.push('站外请求')
    return route.abort()
  })
  context.on('page', (p) => p.on('pageerror', (e) => issues.push(e.message)))
  const p = await context.newPage()
  const response = await p.goto(origin + '/#/projects/p0')
  const tls = await response.securityDetails()
  assert.ok(/TLS 1\.[23]/.test(tls.protocol), tls.protocol)
  await field(p, '登录账号').fill(admin.username)
  await field(p, '登录密码').fill(admin.password)
  await btn(p, '登录').click()
  await expect(p.locator('.project-detail')).toBeVisible()
  const session = (await context.cookies()).find((c) => c.name === '__Host-aw_trial')
  assert.ok(session?.httpOnly && session.secure && session.sameSite === 'Strict' && session.path === '/')
  assert.ok(!(await p.evaluate(() => document.cookie)).includes('aw_trial'))
  const second = await context.newPage()
  await visit(second, origin, '/projects/p0', '.project-detail')
  for (const tab of [p, second]) await btn(tab, '编辑项目').click()
  await field(p, '项目名称').fill('主页面保存的版本')
  await field(second, '项目名称').fill('另一页面未提交的版本')
  await btn(p, '保存').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  await btn(second, '保存').click()
  await expect(second.locator('dialog .form-error')).toContainText('已在其他页面更新')
  await expect(btn(second, '保存')).toBeDisabled()
  await expect(field(second, '项目名称')).toHaveValue('另一页面未提交的版本')
  await btn(second, '取消').click()
  await expect(second.locator('.page-title')).toContainText('主页面保存的版本')
  await second.reload()
  await expect(second.locator('.page-title')).toContainText('主页面保存的版本')
  for (const tab of [p, second]) {
    await visit(tab, origin, '/templates/tpl0', '.form-panel')
    await btn(tab, '编辑模板').click()
  }
  await field(p, '模板名称').fill('视觉设计审校')
  await field(second, '模板名称').fill('未提交的模板')
  await btn(p, '保存模板').click()
  await expect(p.locator('.page-title h1')).toHaveText('视觉设计审校')
  await btn(second, '保存模板').click()
  await expect(second.locator('.form-error')).toContainText('模板已在其他页面更新')
  await expect(field(second, '模板名称')).toHaveValue('未提交的模板')
  await expect(btn(second, '保存模板')).toBeDisabled()
  await btn(second, '放弃本页修改并加载最新内容').click()
  await expect(field(second, '模板名称')).toHaveValue('视觉设计审校')
  await expect(btn(second, '保存模板')).toBeEnabled()
  await visit(second, origin, '/publish', '.publish')
  await field(second, '任务名称').fill('本次登录期间的编辑')
  const draft = () =>
    second.evaluate(() => Object.keys(sessionStorage).some((name) => name.startsWith('aw-publish-')))
  await expect.poll(draft).toBe(true)
  await p.locator('.profile').click()
  await btn(p, '退出登录').click()
  await expect(second.locator('.access-panel')).toBeVisible()
  await expect.poll(draft).toBe(false)
  assert.equal((await context.cookies()).length, 0)
  assert.deepEqual(issues, [])
  console.log('本机 HTTPS 代理、证书验证、' + tls.protocol + '、Cookie、多标签冲突保护和同步退出通过')
  writeFileSync(
    join(folder, 'result.json'),
    JSON.stringify({ protocol: tls.protocol, browser: browser.version(), issues }),
  )
} finally {
  await browser?.close()
  proxy.closeAllConnections()
  await new Promise((resolve) => proxy.close(resolve))
  await backend?.stop()
}

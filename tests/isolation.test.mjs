import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { fixture, inviteStaff } from './trial-utils.mjs'
import { validateOrigin } from '../server/http.mjs'

test('协作时个人消息、问答与偏好不打断其他人的编辑，业务写入依然检查版本', async (ctx) => {
  const app = await fixture(ctx)
  const { admin, initial } = app
  await admin.login(initial)
  const { target: manager } = await inviteStaff(app, '项目负责人', 'pmreader')
  const owner = await admin.state()
  const sw = await manager.cmd({ type: 'dashboard', value: 'trend' })
  const read = await manager.cmd({ type: 'notice.read' })
  const chat = await manager.cmd({ type: 'chat', text: '可用余额和待付款任务有哪些' })
  for (const [i, state] of [sw, read, chat].entries()) {
    assert.equal(state.revision, owner.revision)
    assert.equal(state.preferencesRevision, i + 1)
  }
  const links = chat.data.chats[0].messages[0].links
  assert.ok(links.some((l) => l.url === '/tasks?tab=待付款'))
  assert.ok(!links.some((l) => l.url === '/finance'))
  const add = { type: 'term', entity: 'skills', name: '项目交接', remove: false }
  const saved = await admin.cmd(add, 200, owner.revision)
  assert.equal(saved.revision, owner.revision + 1)
  assert.equal(saved.preferencesRevision, 0)
  assert.ok(saved.data.notices.some((n) => !n.read))
  assert.equal(saved.data.chats.length, 0)
  await manager.cmd({ ...add, name: '并发资料' }, 409, owner.revision)
  const fresh = await manager.cmd({ type: 'dashboard', value: 'classic' }, 200, owner.revision)
  assert.equal(fresh.revision, saved.revision)
  assert.equal(fresh.preferencesRevision, 4)
  assert.equal(fresh.data.chats.length, 1)
  await manager.cmd({ ...add, name: '并发资料' })
})

test('模拟充值仅管理员可操作，金额按分入账，复用旧版本不会重复充值，不参与发票', async (ctx) => {
  const app = await fixture(ctx, false)
  const { admin, initial } = app
  await admin.login(initial)
  const { target: manager } = await inviteStaff(app, '项目负责人', 'editor')
  const { target: finance } = await inviteStaff(app, '财务专员', 'bookkeeper')
  const command = { type: 'fund.credit', amount: 0.17 }
  await admin.state()
  for (const value of [0, -12, 0.001, 999999999, 1e12, '0.17']) {
    await admin.cmd({ ...command, amount: value }, 422)
  }
  const before = await admin.state()
  await manager.cmd(command, 403)
  await finance.cmd(command, 403)
  const results = await Promise.all(
    [1, 2].map(() => admin.req('command', { revision: before.revision, command }, 0)),
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const { data } = await admin.state()
  assert.equal(data.credits.length, 1)
  assert.equal(data.credits[0].person, initial.name)
  assert.equal(data.balance, 1000000.17)
  assert.deepEqual(data.payments, [])
  await admin.cmd({ type: 'invoice.save', txId: data.credits[0].id, title: '测试公司', register: true }, 422)
  assert.equal((await finance.state()).data.credits.length, 1)
  assert.deepEqual((await manager.state()).data.credits, [])
  assert.equal((await admin.call('accounts')).events.filter((e) => e.action === 'fund.credit').length, 1)
})

test('HTTPS 反向代理约定、会话标志、同源登录、异源拒绝和回环探针', async (ctx) => {
  const origin = 'https://trial.example.test'
  for (const address of [
    origin + '/',
    origin + '/path',
    'http://trial.example.test',
    origin + '?unsafe',
    origin + '#x',
  ])
    assert.throws(() => validateOrigin(address))
  const { base, initial } = await fixture(ctx, false, origin)
  const proxy = (path, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        base + '/api/' + path,
        {
          method: body ? 'POST' : 'GET',
          headers: { Host: 'trial.example.test', Origin: origin, 'Content-Type': 'application/json', ...headers },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (c) => (text += c))
          res.on('end', () => resolve({ headers: res.headers, status: res.statusCode, body: JSON.parse(text) }))
        },
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  assert.equal((await fetch(base + '/api/health')).status, 200)
  assert.equal((await fetch(base + '/api/workspace')).status, 403)
  assert.equal((await proxy('login', initial, { Origin: 'https://other.example.test' })).status, 403)
  assert.equal((await proxy('login', initial, { Host: 'other.example.test' })).status, 403)
  const login = await proxy('login', initial)
  assert.equal(login.status, 200)
  const cookie = login.headers['set-cookie'][0]
  assert.match(cookie, /^__Host-aw_trial=/)
  for (const part of ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(cookie.includes(part))
  assert.doesNotMatch(cookie, /Domain=/i)
  const headers = { Cookie: cookie.split(';')[0] }
  const state = await proxy('workspace', undefined, headers)
  assert.equal(state.status, 200)
  const body = { command: { type: 'fund.credit', amount: 100 }, revision: state.body.revision }
  assert.equal((await proxy('command', body, headers)).status, 403)
  assert.equal((await proxy('command', body, { ...headers, 'X-AW-CSRF': login.body.csrf })).status, 200)
  assert.equal((await proxy('logout', {}, { ...headers, 'X-AW-CSRF': login.body.csrf })).status, 200)
  assert.equal((await proxy('workspace', undefined, headers)).status, 401)
})

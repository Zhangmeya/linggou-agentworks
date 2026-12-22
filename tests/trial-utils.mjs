import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { once } from 'node:events'
import { makeServer } from '../server/http.mjs'
import { initTrial } from '../server/auth.mjs'
export const user = (name) => ({ username: name, password: randomBytes(24).toString('hex') })
export function directory(title = 'trial-') {
  const root = resolve('test-results')
  mkdirSync(root, { recursive: true })
  return mkdtempSync(join(root, title))
}
export async function fixture(ctx, samples = true, origin = '') {
  const folder = directory()
  const initial = { ...user('admin'), name: '安宁', company: '交付内测中心', samples }
  await initTrial(folder, initial)
  const app = await launch(ctx, folder, origin)
  return { ...app, folder, initial, admin: app.client() }
}
export async function launch(ctx, folder, origin = '') {
  const server = makeServer({ folder, dist: resolve('dist'), trial: true, origin })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  ctx.after(() => new Promise((r) => server.close(r)))
  const base = 'http://127.0.0.1:' + server.address().port
  return { base, client: () => client(base, origin) }
}
export function client(base, origin = '') {
  let cookie = '',
    csrf = '',
    revision = 0
  async function req(path, body, expect = 200, headers = {}) {
    const url = base + '/api/' + path
    const write = body !== undefined
    const buffer = Buffer.isBuffer(body)
    const response = await fetch(url, {
      method: write ? 'POST' : 'GET',
      headers: {
        ...(origin ? { host: new URL(origin).host } : {}),
        Cookie: cookie,
        ...(write
          ? {
              'Content-Type': buffer ? 'application/octet-stream' : 'application/json',
              Origin: origin || base,
              'x-aw-csrf': csrf,
            }
          : {}),
        ...headers,
      },
      body: buffer ? body : write ? JSON.stringify(body) : undefined,
    })
    const data = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : Buffer.from(await response.arrayBuffer())
    if (expect)
      assert.equal(
        response.status,
        expect,
        path + ' ' + String(body?.command?.type || '') + ' ' + (data.error || ''),
      )
    if (response.ok) {
      const set = response.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      if (data.csrf) csrf = data.csrf
      if (data.revision) revision = data.revision
    }
    return { data, status: response.status, headers: response.headers }
  }
  const call = (...args) => req(...args).then((r) => r.data)
  return {
    req,
    call,
    state: () => call('workspace'),
    async cmd(command, status = 200, rev = revision) {
      return call('command', { revision: rev, command }, status)
    },
    async login(account) {
      await call('login', account)
      return call('workspace')
    },
    async issue(data = {}) {
      return call('invitations', data)
    },
    async upload(name, text, status = 201) {
      return call('files?name=' + encodeURIComponent(name), Buffer.from(text), status)
    },
    cloneCookie() {
      return { Cookie: cookie, 'x-aw-csrf': csrf }
    },
  }
}
export const inviteStaff = async (app, role, username) => {
  const { admin, client } = app
  const w = await admin.state()
  const member = await admin.cmd({ type: 'member.save', name: '内测' + username, role, group: w.data.groups[0] })
  const invite = await admin.issue({ memberId: member.id })
  const credentials = user(username)
  const target = client()
  await target.call('register', { ...credentials, code: invite.code })
  const result = await target.state()
  assert.equal(result.viewer.role, role)
  assert.equal(result.revision, member.revision, '已有成员激活不能让其他人的表单失效')
  return { target, id: member.id, credentials }
}

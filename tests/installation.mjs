import assert from 'node:assert/strict'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { service, manage, owner } from './runtime-utils.mjs'

// Only Node built-ins and the packaged entry points are required by this exercise.
export async function exerciseInstall(root, work, version) {
  const folder = join(work, 'business')
  const restored = join(work, 'recovered')
  const file = join(work, 'backup.sqlite')
  const o = owner()
  const login = { username: o.username, password: o.password }
  const args = ['init', '--username', o.username, '--name', o.name, '--company', o.company]
  const command = (dir, ...a) => manage(root, dir, a)
  await manage(root, folder, ['init', '--missing'], o.password, 1)
  await manage(root, folder, ['init', '--username'], o.password, 1)
  await manage(root, folder, ['init', '--data', folder], o.password, 1)
  await manage(root, folder, ['prune', '--days', 'invalid'], '', 1)
  await manage(root, folder, args, o.password)
  await manage(root, folder, args, o.password, 1)
  console.log('初始化与命令参数检查通过')
  let active
  let cookie = '',
    csrf = ''
  async function request(route, body, status = 200) {
    const file = Buffer.isBuffer(body)
    const r = await fetch(active.base + '/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        cookie,
        'x-aw-csrf': csrf,
        'Content-Type': file ? 'application/octet-stream' : 'application/json',
        Origin: active.base,
      },
      body: file ? body : JSON.stringify(body),
    })
    assert.equal(r.status, status, route)
    const result = (r.headers.get('content-type') || '').includes('application/json')
      ? await r.json()
      : Buffer.from(await r.arrayBuffer())
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    if (result.csrf) csrf = result.csrf
    return result
  }
  const run = async (dir, execute) => {
    active = await service(root, dir, 'trial')
    try {
      assert.equal(active.ready.version, version)
      await execute()
    } finally {
      await active.stop()
    }
  }
  const proof = Buffer.from('内测工作区附件校验')
  let linkId, code, session
  await run(folder, async () => {
    const port = new URL(active.base).port
    const duplicate = spawn(process.execPath, [join(root, 'runtime/trial.mjs')], {
      cwd: root,
      windowsHide: true,
      env: { ...process.env, AGENTWORKS_DATA: folder, AGENTWORKS_PORT: port, AGENTWORKS_ORIGIN: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let error = ''
    duplicate.stderr.on('data', (s) => (error += s.toString()))
    const [exit] = await once(duplicate, 'exit')
    assert.equal(exit, 1)
    assert.match(error, /端口被占用/)
    const html = await fetch(active.base)
    assert.equal(html.status, 200)
    const markup = await html.text()
    assert.ok(markup.includes('灵构智能'))
    const paths = [...markup.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1])
    assert.ok(paths.length >= 3)
    for (const path of paths) {
      const r = await fetch(active.base + path)
      assert.equal(r.status, 200)
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), readFileSync(join(root, 'dist', path)))
    }
    await request('workspace', undefined, 401)
    const auth = await request('login', login)
    assert.equal(auth.viewer.role, '企业管理员')
    session = cookie
    const snap = await request('workspace')
    assert.deepEqual(snap.data.projects, [])
    assert.equal(snap.data.workers.length, 0)
    assert.equal(snap.data.balance, 1000000)
    const result = await request('command', {
      revision: snap.revision,
      command: { type: 'fund.credit', amount: 0.09 },
    })
    assert.equal(result.data.balance, 1000000.09)
    const record = await request('files?name=sample.txt', proof, 201)
    linkId = record.id
    assert.deepEqual(await request('files/' + linkId), proof)
    code = (await request('invitations', {})).code
    await command(folder, 'backup', file)
    await manage(root, folder, ['backup', file], '', 1)
    await request('invitations/check', { code })
    await request('workspace')
  })
  console.log('端口冲突、静态资源、授权写入与在线备份通过')
  await run(folder, async () => {
    assert.equal((await request('workspace')).data.balance, 1000000.09)
    await request('invitations/check', { code })
    assert.deepEqual(await request('files/' + linkId), proof)
  })
  await command(folder, 'verify')
  await command(folder, 'prune', '--days', '30')
  await manage(root, folder, ['restore', file], '', 1)
  await command(restored, 'restore', file)
  await command(restored, 'verify')
  await run(restored, async () => {
    cookie = session
    await request('workspace', undefined, 401)
    await request('invitations/check', { code }, 410)
    await request('login', login)
    assert.equal((await request('workspace')).data.balance, 1000000.09)
    assert.deepEqual(await request('files/' + linkId), proof)
    const next = owner().password
    await manage(root, restored, ['reset', '--username', o.username], next)
    await request('workspace', undefined, 401)
    await request('login', login, 401)
    await request('login', { username: o.username, password: next })
    assert.equal((await request('workspace')).viewer.name, o.name)
  })
  console.log('持久化、异目录恢复、旧会话及邀请撤销、密码重设通过')
}

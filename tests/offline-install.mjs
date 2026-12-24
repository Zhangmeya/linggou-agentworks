import { strict as assert } from 'node:assert'
import { join, dirname, resolve } from 'node:path'
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { cli, offlineService } from './offline-utils.mjs'

const parent = resolve('test-results')
mkdirSync(parent, { recursive: true })
const home = mkdtempSync(join(parent, '离线 数据恢复-'))
const account = { username: 'admin', password: randomBytes(25).toString('hex') }
const form = { ...account, name: '测试管理员', company: '离线工作区' }
const proof = Buffer.from('附件校验　' + randomBytes(18).toString('hex'))
let active,
  session = '',
  csrf = '',
  invite,
  backup,
  asset,
  oldSession,
  firstURL
async function req(path, body, status = 200, extra = {}) {
  const binary = Buffer.isBuffer(body)
  const res = await fetch(active.base + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: active.base,
      'content-type': binary ? 'application/octet-stream' : 'application/json',
      cookie: session,
      'x-aw-csrf': csrf,
      ...extra,
    },
    body: binary ? body : JSON.stringify(body),
  })
  const data = res.headers.get('content-type')?.includes('application/json')
    ? await res.json()
    : Buffer.from(await res.arrayBuffer())
  assert.equal(res.status, status, path + ' ' + (data.error || ''))
  if (res.ok) {
    if (res.headers.has('set-cookie')) session = res.headers.get('set-cookie').split(';')[0]
    if (data.csrf) csrf = data.csrf
  }
  return data
}
const run = async (opts, action) => {
  active = await offlineService(home, opts)
  try {
    await action()
  } finally {
    await active.stop()
  }
}
const holder = createServer()
holder.listen(0, '127.0.0.1')
await once(holder, 'listening')
const occupied = holder.address().port
try {
  await run({ port: occupied, action: 'sample' }, async () => {
    firstURL = active.base
    assert.notEqual(Number(new URL(firstURL).port), occupied)
    assert.ok(active.ready.needsSetup)
    const work = await req('session')
    assert.equal(work.offline.other, active.sample)
    assert.ok(work.offline.setup)
    const example = await fetch(active.sample + '/api/workspace').then((r) => r.json())
    assert.equal(example.data.workers.length, 35)
    assert.ok(example.data.projects.length > 0)
    assert.match(await cli(home, ['start']), /已在运行/)
    assert.ok((await cli(home, ['sample'])).includes(active.sample))
    assert.match(await cli(home, ['backup'], 1), /还没有本机工作区/)
    await req('workspace', undefined, 401)
    await req('offline/stop', {}, 403)
    await req('offline/setup', form, 403, { Origin: active.sample })
    await req('offline/setup', form, 403, { 'x-aw-csrf': 'invalid' })
    await req('offline/setup', { ...form, password: '123' }, 422)
    assert.ok(!existsSync(join(home, 'workspaces', 'main', 'workspace.sqlite')))
    const setup = await req('offline/setup', form)
    assert.equal(setup.viewer.role, '企业管理员')
    assert.match(session, /^aw_offline=/)
    await req('offline/setup', form, 409)
    const snap = await req('workspace')
    assert.equal(snap.data.workers.length, 0)
    assert.deepEqual(snap.data.projects, [])
    assert.deepEqual(snap.data.tasks, [])
    assert.equal(snap.viewer.name, form.name)
    const added = await req('command', { revision: snap.revision, command: { type: 'fund.credit', amount: 0.09 } })
    assert.equal(added.data.balance, 1000000.09)
    asset = (await req('files?name=' + encodeURIComponent('测试 附件.txt'), proof, 201)).id
    assert.deepEqual(await req('files/' + asset), proof)
    invite = (await req('invitations', {})).code
    await req('offline/backup', {}, 403, { 'x-aw-csrf': '' })
    await req('offline/backup', {}, 401, { cookie: '' })
    const result = await req('offline/backup', {})
    backup = result.file
    assert.equal(dirname(backup), join(home, 'backups'))
    assert.equal(result.summary.files, 1)
    assert.equal(result.summary.bytes, proof.length)
    assert.ok(existsSync(backup))
    assert.equal(readFileSync(backup).includes(Buffer.from(account.password)), false)
    assert.match(await cli(home, ['restore', backup, '--confirm'], 1), /先停止/)
    await req('invitations/check', { code: invite })
    const changed = await req('command', {
      revision: added.revision,
      command: { type: 'fund.credit', amount: 0.26 },
    })
    assert.equal(changed.data.balance, 1000000.35)
    oldSession = session
    console.log('通过 默认端口冲突回退、重复启动、样例隔离、首次开通、同源和备份权限、在线备份')
  })
} finally {
  await new Promise((resolve) => holder.close(resolve))
}
assert.match(await cli(home, ['manage'], 0, '3\n'), /数据检查通过/)
await run({ reuse: true }, async () => {
  assert.equal(firstURL, active.base)
  assert.equal(active.ready.needsSetup, false)
  await req('workspace', undefined, 401)
  await req('login', account)
  assert.equal((await req('workspace')).data.balance, 1000000.35)
  assert.deepEqual(await req('files/' + asset), proof)
  await req('invitations/check', { code: invite })
  console.log('通过 停止后重新启动、旧会话失效、原始邀请可用、工作区及中文附件持久化')
})
const broken = join(home, '无效备份.sqlite')
writeFileSync(broken, 'invalid sqlite snapshot')
await cli(home, ['restore', broken, '--confirm'], 1)
await cli(home, ['restore', join(home, 'practice', 'workspace.sqlite'), '--confirm'], 1)
await cli(home, ['restore', backup], 1)
assert.equal(existsSync(join(home, 'current.json')), false)
assert.equal(readdirSync(join(home, 'workspaces')).length, 1)
assert.match(await cli(home, ['restore', backup, '--confirm']), /恢复完成/)
assert.equal(readdirSync(join(home, 'workspaces')).length, 2)
assert.equal(readdirSync(join(home, 'backups')).filter((s) => s.endsWith('.sqlite')).length, 2)
assert.match(await cli(home, ['verify']), /数据检查通过/)
await run({ port: 6667 }, async () => {
  assert.notEqual(new URL(active.base).port, '6667')
  assert.notEqual(new URL(active.sample).port, '6668')
  session = oldSession
  await req('workspace', undefined, 401)
  await req('invitations/check', { code: invite }, 410)
  await req('login', account)
  assert.equal((await req('workspace')).data.balance, 1000000.09)
  assert.deepEqual(await req('files/' + asset), proof)
  assert.match(await cli(home, ['manage'], 0, '1\n'), /备份完成/)
  console.log('通过 拒绝损坏文件和样例库、恢复前备份、保留原库、无效化旧邀请、金额回退与附件逐字节还原')
})
assert.match(await cli(home, ['stop']), /未运行/)
console.log('AW_OFFLINE_PASS', process.platform, process.arch, process.version)

import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { tmp, owner, output, manage, service } from './runtime-utils.mjs'
import { cli, offlineService } from './offline-utils.mjs'
const offline = process.env.AW_TEST_OFFLINE === '1'
const account = owner()
const root = tmp('readiness-')
if (!offline)
  await manage(
    output,
    root,
    ['init', '--name', account.name, '--company', account.company, '--samples'],
    account.password,
  )
const launch = () => (offline ? offlineService(root, { viaLauncher: false }) : service(output, root, 'trial'))
let instance = await launch()
try {
  const sessions = []
  const call = async (route, session, body, expected = 200) => {
    const { base } = instance
    const binary = Buffer.isBuffer(body)
    const response = await fetch(base + '/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...session,
        origin: base,
        'content-type': binary ? 'application/octet-stream' : 'application/json',
      },
      body: binary ? body : JSON.stringify(body),
    })
    if (expected) assert.equal(response.status, expected, route + ' ' + response.status)
    const item = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : Buffer.from(await response.arrayBuffer())
    if (route === 'login') {
      assert.ok(item.csrf)
      sessions.push({ 'x-aw-csrf': item.csrf, cookie: response.headers.get('set-cookie').split(';')[0] })
    }
    return { status: response.status, item }
  }
  if (offline) {
    const { item } = await call('session', {})
    await call('offline/setup', { 'x-aw-csrf': item.csrf }, account)
  }
  const count = 10,
    rounds = 24
  for (let n = 0; n < count; n++) {
    await call('login', {}, { username: account.username, password: account.password })
  }
  const initial = (await call('workspace', sessions[0])).item
  const timings = []
  await Promise.all(
    sessions.map(async (s) => {
      for (let n = 0; n < rounds; n++) {
        const begin = performance.now()
        const { item } = await call('workspace', s)
        timings.push(performance.now() - begin)
        assert.equal(item.viewer.name, account.name)
        assert.equal(item.revision, initial.revision)
        assert.equal(item.data.tasks.length, initial.data.tasks.length)
      }
    }),
  )
  timings.sort((a, b) => a - b)
  const p95 = Math.round(timings[Math.ceil(timings.length * 0.95) - 1])
  const requests = sessions.map((_, i) => ({
    revision: initial.revision,
    requestId: crypto.randomUUID(),
    command: { type: 'fund.credit', amount: 20 + i / 100 },
  }))
  const writes = await Promise.all(sessions.map((s, i) => call('command', s, requests[i], 0)))
  const ok = writes.filter((r) => r.status === 200)
  const conflict = writes.filter((r) => r.status === 409)
  assert.equal(ok.length, 1)
  assert.equal(conflict.length, count - 1)
  const latest = (await call('workspace', sessions[1])).item
  assert.equal(latest.revision, initial.revision + 1)
  assert.equal(latest.data.balance, ok[0].item.data.balance)
  assert.equal(latest.data.credits.length, 1)
  console.log(
    '本机回环测试，' +
      count +
      ' 个并发会话，' +
      timings.length +
      ' 次工作区读取全部通过，p95 ' +
      p95 +
      ' 毫秒。同一版本提交 ' +
      count +
      ' 笔不同写入，1 笔成功、其余 ' +
      conflict.length +
      ' 笔提示版本冲突',
  )
  const size = 50 * 1024 ** 2
  const file = Buffer.alloc(size, 65)
  file.write('header at start')
  file.write('ending', size - 6)
  const name = '大小边界核验.txt'
  const upload = await call('files?name=' + encodeURIComponent(name), sessions[0], file, 201)
  assert.equal(upload.item.size, size)
  const result = await call('files/' + upload.item.id, sessions[2])
  assert.ok(result.item.equals(file))
  console.log('50 MiB 原始附件上传与跨会话下载逐字节相同')
  // Only terminate the temporary trial process created by this test.
  await instance.stop(true)
  instance = await launch()
  if (offline) {
    await call('workspace', sessions[0], undefined, 401)
    await call('login', {}, account)
    sessions[3] = sessions[4] = sessions.at(-1)
  }
  const repeated = requests[writes.findIndex((r) => r.status === 200)]
  const replay = (await call('command', sessions[3], repeated)).item
  assert.equal(replay.id, ok[0].item.id)
  assert.equal(replay.revision, latest.revision)
  assert.deepEqual(replay.data.credits, latest.data.credits)
  assert.equal(replay.data.balance, latest.data.balance)
  const recovered = await call('files/' + upload.item.id, sessions[4])
  assert.ok(recovered.item.equals(file))
  console.log('测试服务异常退出后重启，原操作重试仍只入账一次，50 MiB 附件再次逐字节一致')
  await instance.stop()
  if (offline) await cli(root, ['verify'])
  else await manage(output, root, ['verify'])
  console.log('服务关闭后数据库及附件校验通过')
  const report = {
    restart: true,
    version: instance.ready.version,
    host: process.platform,
    arch: process.arch,
    node: process.version,
    sessions: count,
    reads: timings.length,
    p95,
    success: ok.length,
    conflicts: conflict.length,
    bytes: size,
  }
  writeFileSync(
    resolve('test-results', offline ? 'offline-readiness.json' : 'readiness.json'),
    JSON.stringify(report, null, 2),
  )
} finally {
  await instance.stop()
}

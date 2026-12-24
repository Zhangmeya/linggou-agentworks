import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { bindBrowser } from '../server/loopback.mjs'
import { mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makeServer } from '../server/http.mjs'
import { seed } from '../domain/seed.ts'
import { commandSchema, inviteCode } from '../domain/model.ts'
import { metrics, waiting, emptyTask, day, useTemplate, projectProgress } from '../domain/helpers.ts'
import { apply } from '../domain/service.ts'
import { reply } from '../domain/assistant.ts'
import { mkdirSync } from 'node:fs'

test('首页指标来自任务、报名、人员和付款记录', () => {
  const w = seed()
  assert.deepEqual(metrics(w), { review: 3, working: 11, inspect: 0, available: 35, escrow: 58000 })
  assert.equal(waiting(w), 7500)
  assert.equal(w.projects.length, 8)
  assert.equal(w.projects.filter((p) => p.status === '已完成').length, 5)
  assert.ok(reply(w, '找北京的文案策划').answer.includes('陈晓'))
  assert.ok(!reply(w, '找北京的文案策划').answer.includes('上海'))
})
test('草稿、模板、发布、指派、分步交付、退回、通过、结算、归档、恢复', () => {
  const w = seed()
  const run = (c) => apply(w, commandSchema.parse(c))
  const data = { ...emptyTask(), name: '测试项目的素材制作' }
  const id = run({ type: 'task.save', data, draft: true })
  const t = w.tasks[0]
  assert.equal(t.state, '草稿')
  assert.throws(() => run({ type: 'task.save', data, id, draft: false }), /任务模式/)
  Object.assign(data, {
    projectId: 'p1',
    mode: '人天',
    budget: 100,
    fee: 110,
    roleId: 'r1',
    templateId: 'tpl0',
    desc: '制作素材',
    location: '居家办公',
    start: day(),
    due: day(10),
  })
  data.points = useTemplate(w.templates[0].points, data.start, data.due)
  assert.equal(data.points[2].date, data.due)
  assert.throws(() => run({ type: 'task.save', data, id, draft: false }), /预算/)
  data.fee = 50
  data.people = 2
  run({ type: 'task.save', data, id, draft: false })
  assert.equal(t.state, '招募中')
  run({ type: 'task.assign', id, workerId: 'w0' })
  assert.equal(t.state, '招募中')
  assert.throws(() => run({ type: 'task.assign', id, workerId: 'w0' }), /已选择/)
  run({ type: 'task.assign', id, workerId: 'w1' })
  assert.equal(t.state, '进行中')
  assert.ok(projectProgress(w.projects[1], w.tasks) > 0)
  const act = (action, text = '') => run({ type: 'task.action', id, action, text })
  assert.throws(() => act('submit', '交付'), /检查点/)
  act('punch')
  act('log', '已整理好本次资料')
  assert.equal(t.punches.length, 1)
  act('point')
  act('point')
  act('point')
  act('submit', '第一稿')
  act('return', '请补充源文件')
  assert.equal(t.done, 2)
  act('point')
  act('submit', '已补充')
  assert.equal(t.state, '验收中')
  const dispute = run({ type: 'dispute.create', taskId: id, reason: '未确定交付格式' })
  assert.throws(() => act('approve'), /争议/)
  run({ type: 'dispute.resolve', id: dispute, result: '已确认' })
  act('approve')
  assert.equal(t.state, '待付款')
  const before = w.balance
  act('pay')
  assert.equal(t.state, '已完成')
  assert.equal(w.balance, before - 100)
  assert.throws(() => act('pay'))
  assert.equal(w.balance, before - 100)
  run({ type: 'archive', id, entity: 'task', archived: true })
  assert.equal(t.archived, true)
  run({ type: 'archive', id, entity: 'task', archived: false })
  assert.equal(t.archived, false)
})
test('本机服务持久化、并发版本保护及附件往返', async (ctx) => {
  const dir = resolve('test-results')
  mkdirSync(dir, { recursive: true })
  const folder = mkdtempSync(join(dir, 'sqlite-'))
  let server, base
  async function start() {
    server = makeServer({ folder, dist: resolve('dist') })
    await bindBrowser(server)
    base = 'http://127.0.0.1:' + server.address().port
  }
  async function stop() {
    const closed = once(server, 'close')
    server.close()
    await closed
  }
  await start()
  ctx.after(() => (server.listening ? stop() : null))
  const read = () => fetch(base + '/api/workspace').then((r) => r.json())
  const write = (command, revision = 1) =>
    fetch(base + '/api/command', {
      method: 'POST',
      body: JSON.stringify({ command, revision }),
      headers: { 'Content-Type': 'application/json' },
    })
  const snapshot = await read()
  assert.equal(snapshot.revision, 1)
  const file = await fetch(base + '/api/files?name=' + encodeURIComponent('验收样例.txt'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: '初版文件',
  }).then((r) => r.json())
  const draft = { type: 'task.save', data: { ...emptyTask(), name: '测试', files: [file] }, draft: true }
  assert.equal((await write(draft)).status, 200)
  assert.equal((await write(draft)).status, 409)
  assert.equal((await write({ type: 'task.action', id: 't0', action: 'pay', text: '' }, 2)).status, 422)
  await stop()
  await start()
  const after = await read()
  assert.equal(after.revision, 2)
  assert.equal(after.data.tasks[0].name, '测试')
  assert.equal(after.data.tasks[0].files[0].size, 12)
  assert.equal(await fetch(base + '/api/files/' + file.id).then((r) => r.text()), '初版文件')
  const signup = {
    type: 'worker.join',
    code: inviteCode,
    taskId: 't0',
    data: { name: '样例报名', city: '苏州', role: '文案策划', bio: '分镜稿撰写', samples: [file] },
  }
  const mismatch = { ...signup, data: { ...signup.data, samples: [{ ...file, name: '非原始作品名.txt' }] } }
  assert.equal((await write(mismatch, 2)).status, 422)
  assert.equal((await read()).data.workers.length, 35)
  assert.equal((await write(signup, 2)).status, 200)
  const latest = await read()
  const applicant = latest.data.workers[0]
  assert.equal(applicant.samples[0].id, file.id)
  assert.ok(latest.data.tasks.find((t) => t.id === 't0').applicants.includes(applicant.id))
  assert.equal((await fetch(base + '/api/workspace', { headers: { Origin: 'https://example.org' } })).status, 403)
})

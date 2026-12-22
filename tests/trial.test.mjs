import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { directory, fixture, inviteStaff, launch, user } from './trial-utils.mjs'
import { makeBackup, restoreBackup, checkDatabase, pruneUploads } from '../server/maintenance.mjs'
import { database, transaction } from '../server/store.mjs'
import { resetPassword, passwordHash, initTrial } from '../server/auth.mjs'
import { validateOrigin, makeServer } from '../server/http.mjs'
import { emptyTask, day, newPoint } from '../domain/helpers.ts'
import { inviteCode } from '../domain/constants.ts'

test('内测模式拒绝未初始化、演示混用和覆盖已有库，初始空库不含客户及人员样例', async (ctx) => {
  const { folder, admin, initial } = await fixture(ctx, false)
  assert.throws(() => database(directory(), true), /初始化/)
  assert.throws(() => database(folder), /类型不匹配/)
  const local = directory()
  database(local).close()
  assert.throws(() => database(local, true), /类型不匹配/)
  await assert.rejects(initTrial(folder, initial), /已有数据库/)
  await assert.rejects(initTrial(directory(), { ...initial, password: '123' }), /密码/)
  assert.throws(() => validateOrigin('http://test.example'), /HTTPS/)
  assert.throws(() => validateOrigin('https://test.example/path'), /HTTPS/)
  assert.throws(() => makeServer({ folder: local, origin: 'https://test.example', dist: resolve('dist') }), /只有/)
  assert.equal(validateOrigin('https://intranet.example'), 'https://intranet.example')
  const { data, viewer } = await admin.login(initial)
  assert.equal(viewer.name, initial.name)
  assert.equal(data.members.length, 1)
  assert.equal(data.members[0].name, initial.name)
  assert.ok(data.roles.length > 0 && data.templates.length > 0)
  for (const field of ['tasks', 'projects', 'workers', 'notices', 'payments', 'invoices', 'disputes', 'chats'])
    assert.equal(data[field].length, 0)
  assert.ok(!JSON.stringify(data).includes('栾志强'))
})

test('访问控制、来源、请求校验、密码变更、旧会话失效、退出和登录限流', async (ctx) => {
  const { admin, initial, client } = await fixture(ctx)
  const anonymous = await admin.call('session')
  assert.equal(anonymous.viewer, undefined)
  assert.equal(anonymous.mode, 'trial')
  for (const path of ['workspace', 'files/aaa', 'accounts', 'invitations']) await admin.call(path, undefined, 401)
  await admin.call('files?name=test.txt', Buffer.from('test'), 401)
  await admin.call('command', {}, 401)
  await admin.call('login', initial, 403, { Origin: 'https://example.org' })
  await admin.call('login', initial, 403, { Origin: '' })
  await admin.call('login', initial, 415, { 'Content-Type': 'text/plain' })
  await admin.call('login', user('admin'), 401)
  const result = await admin.req('login', initial)
  const set = result.headers.get('set-cookie')
  assert.match(set, /HttpOnly/)
  assert.match(set, /SameSite=Strict/)
  assert.match(result.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(result.data.viewer.role, '企业管理员')
  const other = client()
  await other.login(initial)
  await admin.call('command', {}, 403, { 'x-aw-csrf': 'mismatch' })
  await admin.call('command', {}, 422)
  await admin.call('password', { current: 'missing', password: initial.password + 'next' }, 422)
  const next = { ...user('admin') }
  const old = admin.cloneCookie()
  await admin.call('password', { current: initial.password, password: next.password })
  assert.equal((await admin.state()).viewer.id, 'user0')
  await admin.call('workspace', undefined, 401, old)
  await other.call('workspace', undefined, 401)
  await other.call('login', initial, 401)
  await admin.call('logout', {})
  await admin.call('workspace', undefined, 401)
  await admin.login(next)
  for (let n = 0; n < 8; n++) await other.call('login', user('dummyuser'), 401)
  await other.call('login', user('dummyuser'), 429)
  const log = await admin.call('accounts')
  for (const val of [initial.password, next.password, 'scrypt-v1', result.data.csrf])
    assert.equal(JSON.stringify(log).includes(val), false)
})

test('成员开通、停用、重新启用、变更角色、后台密码重置、会话超时与个人偏好隔离', async (ctx) => {
  const app = await fixture(ctx)
  const { admin, initial, folder } = app
  await admin.login(initial)
  const { id, target, credentials } = await inviteStaff(app, '项目负责人', 'pm1')
  await target.cmd({ type: 'dashboard', value: 'trend' })
  await target.cmd({ type: 'chat', text: '有哪些待验收任务' })
  await target.cmd({ type: 'notice.read' })
  const manager = await target.state()
  const owner = await admin.state()
  assert.equal(manager.data.dashboard, 'trend')
  assert.equal(manager.data.chats.length, 1)
  assert.equal(manager.data.notices.filter((n) => !n.read).length, 0)
  assert.equal(owner.data.dashboard, 'classic')
  assert.equal(owner.data.chats.length, 0)
  assert.ok(owner.data.notices.some((n) => !n.read))
  const chat = await admin.cmd({ type: 'chat', text: '任务中心' })
  await target.state()
  await target.cmd({ type: 'chat', id: chat.id, text: '新问题' }, 422)
  await target.call('accounts', undefined, 403)
  await target.call('invitations', { memberId: 'user2' }, 403)
  await target.cmd({ type: 'member.save', name: '新用户', role: '企业管理员', group: '政企' }, 403)
  await target.cmd({ type: 'task.action', id: 't13', action: 'pay', text: '' }, 403)
  await target.cmd({ type: 'setting.save', kind: 'agent', id: 's0', enabled: false, name: '助手', desc: '' }, 403)
  await target.cmd({ type: 'term', entity: 'groups', name: '新组', remove: false }, 403)
  await admin.call('accounts/status', { id: 'user0', disabled: true }, 422)
  const link = await target.issue()
  await admin.call('accounts/status', { id, disabled: true })
  await target.call('workspace', undefined, 401)
  await target.call('invitations/check', { code: link.code }, 410)
  await target.call('login', credentials, 401)
  await admin.call('accounts/status', { id, disabled: false })
  await target.login(credentials)
  const member = (await admin.state()).data.members.find((m) => m.id === id)
  await admin.cmd({ type: 'member.save', ...member, role: '财务专员' })
  await target.call('workspace', undefined, 401)
  const state = await target.login(credentials)
  assert.equal(state.viewer.role, '财务专员')
  const db = database(folder, true)
  try {
    const next = user(credentials.username)
    const hash = await passwordHash(next.password)
    transaction(db, () => resetPassword(db, next.username, hash))
    await target.call('workspace', undefined, 401)
    await target.login(next)
    db.prepare('UPDATE sessions SET touched=0 WHERE account=?').run(id)
    await target.call('workspace', undefined, 401)
    await target.login(next)
    db.prepare('UPDATE sessions SET expiry=0 WHERE account=?').run(id)
    await target.call('workspace', undefined, 401)
  } finally {
    db.close()
  }
})

test('撤销、过期、一次性邀请、在库报名、禁止冒名及重复操作，注册失败不会消耗邀请', async (ctx) => {
  const app = await fixture(ctx)
  const { admin, initial, folder, client } = app
  await admin.login(initial)
  const stranger = client()
  const revoke = await admin.issue()
  const expire = await admin.issue()
  const link = await admin.issue()
  const list = await admin.call('invitations')
  assert.equal(list.length, 3)
  assert.equal(JSON.stringify(list).includes(link.code), false)
  await admin.call('invitations/revoke', { id: revoke.id })
  const db = new DatabaseSync(join(folder, 'workspace.sqlite'))
  db.prepare('UPDATE invitations SET expires=0 WHERE id=?').run(expire.id)
  db.close()
  for (const code of [revoke.code, expire.code, inviteCode])
    await stranger.call('invitations/check', { code }, 410)
  const person = {
    ...user('worker1'),
    code: link.code,
    data: { name: '周成', bio: '动画', city: '北京', role: '设计师' },
  }
  await stranger.call('register', { ...person, username: 'admin' }, 409)
  await stranger.call('register', { ...person, data: { ...person.data, role: '其他新角色' } }, 422)
  await stranger.call('register', person)
  assert.equal((await admin.state()).data.workers.length, 36)
  await client().call('register', person, 410)
  const task = await admin.issue({ taskId: 't0' })
  const preview = await stranger.call('invitations/check', { code: task.code })
  assert.equal(preview.task.id, 't0')
  assert.equal(preview.task.applicants, undefined)
  assert.equal(preview.task.files, undefined)
  await stranger.call('invitations/accept', { code: task.code })
  const again = await admin.issue({ taskId: 't0' })
  await stranger.call('invitations/accept', { code: again.code }, 422)
  const me = await stranger.state()
  assert.equal(me.data.tasks.length, 1)
  assert.deepEqual(me.data.tasks[0].applicants, [me.viewer.id])
  await stranger.cmd({ type: 'task.apply', code: inviteCode, workerId: 'w1', taskId: 't1' }, 403)
  await admin.cmd({ type: 'worker.join', code: inviteCode, data: person.data }, 403)
  await admin.call('invitations', { taskId: 't5' }, 422)
})

test('四账号交付全流程、附件授权、检查点、争议挂起、退回再提交、模拟付款并发、发票、备份恢复', async (ctx) => {
  const app = await fixture(ctx, false)
  const { admin, initial, client, folder } = app
  await admin.login(initial)
  const pm = (await inviteStaff(app, '项目负责人', 'delivery')).target
  const finance = (await inviteStaff(app, '财务专员', 'finance')).target
  const freelancer = client()
  const second = client()
  const w = await pm.state()
  const member = w.viewer.name
  const project = await pm.cmd({
    type: 'project.save',
    data: {
      name: '内测项目',
      owner: member,
      group: w.data.groups[0],
      province: '北京市',
      city: '北京市',
      desc: '制作标志',
      priority: '高',
      status: '规划中',
      due: day(7),
    },
  })
  const milestone = await pm.cmd({
    type: 'milestone.save',
    projectId: project.id,
    data: { name: '设计验收', date: day(6), desc: '审查标志' },
  })
  const brief = await pm.upload('需求.txt', '任务范围')
  const orphan = await pm.upload('未使用.txt', '未使用样例')
  const body = {
    ...emptyTask(),
    name: '视觉标志',
    mode: '固定总价',
    location: '居家办公',
    projectId: project.id,
    milestoneId: milestone.id,
    group: w.data.groups[0],
    start: day(),
    due: day(5),
    desc: '交付一套标志',
    budget: 350.15,
    fee: 350.15,
    roleId: 'r1',
    points: [{ ...newPoint(), name: '终审', percent: 100 }],
    files: [brief],
  }
  await pm.cmd({ type: 'task.save', data: { ...body, skills: ['失效项'] }, draft: true }, 422)
  await pm.cmd({ type: 'task.save', data: { ...body, name: '测'.repeat(101) }, draft: false }, 422)
  await pm.cmd(
    {
      type: 'role.save',
      data: { name: '审阅者', skills: ['Figma', 'Figma'], desc: '评审', category: '设计', avatar: 1 },
    },
    422,
  )
  const draft = await pm.cmd({ type: 'task.save', data: body, draft: true })
  await pm.cmd({ type: 'task.save', id: draft.id, data: body, draft: false })
  const id = draft.id
  assert.equal((await pm.state()).data.tasks[0].creator, member)
  const unusedInvite = await pm.issue({ taskId: id })
  const link = await pm.issue({ taskId: id })
  const other = await pm.issue()
  const profile = { name: '测试设计人员', city: '成都', role: '设计师', bio: '平面设计' }
  const creds = user('creator')
  await freelancer.call('register', { ...creds, code: link.code, data: profile })
  await second.call('register', {
    ...user('viewer01'),
    code: other.code,
    data: { ...profile, name: '另一位人员' },
  })
  const start = await freelancer.state()
  assert.equal(start.data.workers.length, 1)
  assert.equal(start.data.projects.length, 0)
  assert.equal(start.data.balance, 0)
  assert.equal(start.data.tasks[0].files.length, 0)
  await freelancer.call('files/' + brief.id, undefined, 404)
  await freelancer.call('files/' + orphan.id, undefined, 404)
  await freelancer.call('invitations', {}, 403)
  const sample = await freelancer.upload('作品.txt', '作品说明')
  await freelancer.cmd({ type: 'worker.profile', data: { ...profile, samples: [sample] } })
  assert.equal((await pm.call('files/' + sample.id)).toString(), '作品说明')
  await second.call('files/' + sample.id, undefined, 404)
  const workerId = start.viewer.id
  const pending = await pm.state()
  const assigned = await pm.cmd({ type: 'task.assign', id, workerId })
  assert.equal(assigned.data.tasks[0].state, '进行中')
  assert.equal(assigned.data.projects[0].status, '进行中')
  assert.ok(!(await pm.call('invitations')).some((row) => row.id === unusedInvite.id))
  await second.call('invitations/check', { code: unusedInvite.code }, 410)
  await pm.cmd({ type: 'task.assign', id, workerId }, 409, pending.revision)
  await pm.cmd({ type: 'task.assign', id, workerId }, 422)
  assert.equal((await freelancer.call('files/' + brief.id)).toString(), '任务范围')
  await second.call('files/' + brief.id, undefined, 404)
  assert.equal((await second.state()).data.tasks.length, 0)
  const act = (action, text = '', files = []) => ({ type: 'task.action', id, action, text, files })
  await freelancer.state()
  await freelancer.cmd(act('point'), 403)
  await freelancer.cmd(act('submit', '尚未确认'), 422)
  await freelancer.cmd(act('log', '补充资料', [orphan]), 422)
  await second.cmd(act('punch'), 403)
  await freelancer.cmd(act('punch', '开始设计'))
  const file = await freelancer.upload('交付说明.txt', '版本一')
  await freelancer.cmd(act('log', '设计说明', [file]))
  const before = await pm.state()
  assert.match(before.data.tasks[0].punches[0].text, /测试设计人员/)
  assert.equal(before.data.tasks[0].logs[0].actor, profile.name)
  await pm.cmd(act('point'))
  await freelancer.state()
  await freelancer.cmd(act('submit', '请确认', [file]))
  await freelancer.cmd(act('approve'), 403)
  await pm.state()
  await pm.cmd(act('return', '补充尺寸'))
  assert.equal((await freelancer.state()).data.tasks[0].done, 0)
  await pm.cmd(act('point'))
  await freelancer.state()
  await freelancer.cmd(act('submit', '补充尺寸完毕'))
  const dispute = await freelancer.cmd({ type: 'dispute.create', taskId: id, reason: '核对费用' })
  await pm.state()
  await pm.cmd(act('approve'), 422)
  await admin.state()
  await admin.cmd({ type: 'dispute.resolve', id: dispute.id, result: '费用无误' })
  await pm.state()
  await pm.cmd(act('approve'))
  await pm.cmd(act('pay'), 403)
  const ready = await finance.state()
  assert.equal(ready.data.workers[0].name, profile.name)
  assert.equal(ready.data.workers[0].bio, undefined)
  assert.equal(ready.data.tasks[0].desc, '')
  await finance.call('files/' + file.id, undefined, 404)
  await finance.cmd(act('return', '不能操作'), 403)
  const results = await Promise.all(
    [1, 2].map(() => finance.req('command', { revision: ready.revision, command: act('pay') }, 0)),
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const paid = await finance.state()
  assert.equal(paid.data.balance, 999649.85)
  assert.equal(paid.data.payments.length, 1)
  assert.equal(paid.data.payments[0].amount, 350.15)
  const receipt = { type: 'invoice.save', txId: paid.data.payments[0].id, title: initial.company, register: false }
  const invoice = await finance.cmd(receipt)
  await finance.cmd({ ...receipt, id: invoice.id, register: true })
  await finance.cmd(receipt, 422)
  await pm.state()
  await pm.cmd({ type: 'milestone.toggle', projectId: project.id, id: milestone.id })
  const finish = await pm.cmd({
    type: 'project.save',
    id: project.id,
    data: { ...project.data.projects[0], status: '已完成' },
  })
  assert.equal(finish.data.projects[0].status, '已完成')
  assert.equal((await freelancer.state()).data.tasks[0].state, '已完成')
  const pendingInvite = await pm.issue()
  const source = join(folder, 'workspace.sqlite'),
    backup = join(folder, 'snapshot.sqlite')
  const info = makeBackup(source, backup)
  assert.equal(info.files, 4)
  assert.throws(() => makeBackup(source, backup), /已存在/)
  assert.throws(() => restoreBackup(backup, folder), /新/)
  const clone = directory('restored-')
  assert.deepEqual(restoreBackup(backup, clone), info)
  assert.deepEqual(checkDatabase(join(clone, 'workspace.sqlite')), info)
  const mirror = await launch(ctx, clone)
  const tester = mirror.client()
  await tester.call('workspace', undefined, 401, admin.cloneCookie())
  await tester.call('invitations/check', { code: pendingInvite.code }, 410)
  assert.ok((await client().call('invitations/check', { code: pendingInvite.code })).company)
  const saved = await tester.login(initial)
  assert.equal(saved.data.invoices[0].state, '已登记')
  assert.equal(saved.data.tasks[0].state, '已完成')
  assert.equal((await tester.call('files/' + file.id)).toString(), '版本一')
  const db = database(clone, true)
  try {
    db.prepare('UPDATE files SET uploaded=1').run()
    assert.equal(pruneUploads(db, 30, false).files, 1)
    assert.equal(pruneUploads(db, 30, true).files, 1)
    assert.equal(pruneUploads(db, 30, false).files, 0)
  } finally {
    db.close()
  }
  await tester.call('files/' + orphan.id, undefined, 404)
  assert.equal((await tester.call('files/' + brief.id)).toString(), '任务范围')
})

test('附件上传格式、空内容、大小、原名下载、头像检查，禁止无效类型', async (ctx) => {
  const app = await fixture(ctx)
  const admin = app.admin
  await admin.login(app.initial)
  for (const [name, text] of [
    ['空.txt', ''],
    ['文档.pdf', 'not pdf'],
    ['文档.xlsx', 'abc'],
    ['照片.jpg', 'bad'],
    ['文件.html', 'abc'],
    ['a/b.txt', 'test'],
    ['bad.txt.exe', '123'],
  ])
    await admin.upload(name, text, 422)
  const avatar = await admin.upload(
    '角色.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOOkXucAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  const p = await admin.req('files/' + avatar.id + '?avatar')
  assert.equal(p.headers.get('content-type'), 'image/png')
  assert.match(p.headers.get('content-disposition'), /^inline/)
  const download = await admin.req('files/' + avatar.id)
  assert.match(download.headers.get('content-disposition'), /^attachment/)
  await admin.cmd({
    type: 'role.save',
    data: { name: '专职剪辑', skills: [], desc: '剪辑', category: '视频', avatar: 0, image: avatar.id },
  })
  const text = await admin.upload('模拟.txt', 'hello')
  await admin.cmd(
    {
      type: 'role.save',
      data: { name: '无效头像', skills: [], desc: '剪辑', category: '视频', avatar: 0, image: text.id },
    },
    422,
  )
  await admin.req('files?name=large.txt', Buffer.alloc(50 * 1024 * 1024 + 1), 413)
})

test('相同操作编号并发重试、跨会话重试只入账一次，保留最新视图并拒绝复用不同参数', async (ctx) => {
  const { admin, initial, folder, client } = await fixture(ctx, false)
  const { revision, data } = await admin.login(initial)
  const requestId = crypto.randomUUID()
  const command = { type: 'fund.credit', amount: 19.25 }
  const op = { requestId, revision, command }
  const result = await Promise.all(Array.from({ length: 5 }, () => admin.call('command', op)))
  for (const r of result) {
    assert.equal(r.revision, revision + 1)
    assert.equal(r.id, result[0].id)
    assert.equal(r.data.balance, data.balance + 19.25)
  }
  await admin.call('command', { ...op, command: { ...command, amount: 99 } }, 409)
  await admin.call('command', { ...op, requestId: 'bad format' }, 422)
  const another = client()
  const latest = await another.login(initial)
  const next = await another.cmd({ type: 'fund.credit', amount: 0.15 })
  const retry = await another.call('command', op)
  assert.equal(retry.id, result[0].id)
  assert.equal(retry.revision, latest.revision + 1)
  assert.equal(retry.data.balance, next.data.balance)
  assert.equal(retry.data.credits.length, 2)
  const db = new DatabaseSync(join(folder, 'workspace.sqlite'), { readOnly: true })
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit WHERE action='fund.credit'").get().n, 2)
    assert.equal(db.prepare('SELECT count(*) AS n FROM command_receipts').get().n, 1)
  } finally {
    db.close()
  }
})

test('本机旧数据库升级不改动业务内容和附件，升级前备份独立可读', () => {
  const folder = directory('legacy-')
  const snapshot = directory('legacy-backup-')
  const source = join(folder, 'workspace.sqlite')
  const backup = join(snapshot, 'backup.sqlite')
  const profile = directory('legacy-source-')
  const sample = database(profile)
  const data = JSON.parse(sample.prepare('SELECT data FROM workspace WHERE id=1').get().data)
  sample.close()
  for (const w of data.workers) delete w.joinedOn
  delete data.credits
  const bytes = Buffer.from('历史任务附件')
  const id = crypto.randomUUID()
  data.tasks[0].files.push({ id, name: '交付.txt', size: bytes.length })
  const text = JSON.stringify(data)
  const old = new DatabaseSync(source)
  old.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE workspace(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL); CREATE TABLE files(id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,content BLOB NOT NULL)',
  )
  old.prepare('INSERT INTO workspace VALUES(1,3,?)').run(text)
  old.prepare('INSERT INTO files VALUES(?,?,?,?)').run(id, '交付.txt', bytes.length, bytes)
  assert.equal(makeBackup(source, backup, 'demo').files, 1)
  old.close()
  assert.throws(() => database(folder, true), /类型不匹配/)
  const upgraded = database(folder)
  try {
    assert.equal(upgraded.prepare('SELECT revision FROM workspace').get().revision, 3)
    assert.equal(upgraded.prepare('SELECT data FROM workspace').get().data, text)
    const file = upgraded.prepare('SELECT owner,content FROM files WHERE id=?').get(id)
    assert.equal(file.owner, 'user0')
    assert.ok(bytes.equals(file.content))
    assert.equal(upgraded.prepare('SELECT mode FROM installation').get().mode, 'demo')
  } finally {
    upgraded.close()
  }
  assert.deepEqual(checkDatabase(source, 'demo'), checkDatabase(backup, 'demo'))
})

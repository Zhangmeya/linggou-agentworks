import { expect } from '@playwright/test'
import { runBrowser, visit, btn } from './browser-utils.mjs'
import { day, emptyTask, newPoint } from '../domain/helpers.ts'
import assert from 'node:assert/strict'

await runBrowser('boundaries', async ({ base, page, capture }) => {
  const p = await page()
  await visit(p, base, '/', '.home-metrics')
  let snap = await p.evaluate(() => fetch('/api/workspace').then((r) => r.json()))
  const send = async (command, status = 200) => {
    const result = await p.evaluate(
      async (body) => {
        const response = await fetch('/api/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        return { status: response.status, body: await response.json() }
      },
      { revision: snap.revision, command },
    )
    assert.equal(result.status, status, command.type + ' ' + (result.body.error || ''))
    if (status === 200) {
      snap = result.body
      return snap.id
    }
  }
  const long = 'W'.repeat(100)
  const project = {
    ...snap.data.projects[0],
    name: '项目' + long.slice(2),
    desc: 'x'.repeat(5000),
    status: '进行中',
  }
  const projectId = await send({ type: 'project.save', data: project })
  await send({ type: 'project.save', data: { ...project, name: long + 'A' } }, 422)
  const skill = 'F'.repeat(100)
  await send({ type: 'term', entity: 'skills', name: skill, remove: false })
  const points = Array.from({ length: 50 }, (_, i) => ({
    ...newPoint(),
    name: 'D'.repeat(247) + String(i + 100),
    percent: (i + 1) * 2,
  }))
  const data = {
    ...emptyTask(),
    name: long,
    desc: 'X'.repeat(5000),
    mode: '固定总价',
    projectId,
    start: day(),
    due: day(365),
    budget: 999999999,
    fee: 999999998.99,
    location: '现场办公',
    city: 'Z'.repeat(250),
    duration: 365,
    points,
    roleId: snap.data.roles[0].id,
    skills: [skill, ...snap.data.skills.filter((s) => s !== skill).slice(0, 9)],
  }
  const task = { type: 'task.save', draft: false, data }
  for (const invalid of [
    { budget: 1000000000 },
    { fee: 2.999 },
    { skills: [...data.skills, '多选的技能'] },
    { points: [...points, points[0]] },
  ]) {
    await send({ ...task, data: { ...data, ...invalid } }, 422)
  }
  const taskId = await send(task)
  await send({ type: 'fund.credit', amount: (99999999999 - Math.round(snap.data.balance * 100)) / 100 })
  await send({ type: 'fund.credit', amount: 0.01 }, 422)
  await p.reload()
  await expect(p.locator('.home-metrics')).toBeVisible()
  for (const width of [1440, 1024, 390, 320]) {
    const go = async (id, path, selector) => {
      await visit(p, base, path, selector)
      await capture(p, width + '-' + id)
    }
    await p.setViewportSize({ width, height: 800 })
    await go('dashboard', '/', '.home-metrics')
    await go('finance', '/finance', '.stat')
    await expect(p.locator('main')).toContainText('999,999,999.99')
    await expect(p.locator('.wide-amount b')).toHaveCount(1)
    assert.ok(
      await p
        .locator('.wide-amount b')
        .evaluate((el) => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1),
      width + ' 金额不能折行',
    )
    await go('projects', '/projects', '.project-table')
    await go('project', '/projects/' + projectId, '.project-detail')
    await go('tasks', '/tasks', '.task-table')
    await btn(p, '看板视图').click()
    await expect(p.locator('.kanban-card').filter({ hasText: long })).toBeVisible()
    await capture(p, width + '-board')
    await go('task', '/tasks/' + taskId, '.candidates')
    await expect(p.locator('.point-list')).toContainText(points.at(-1).name)
    await expect(p.locator('.detail-grid')).toContainText(long)
    assert.ok(
      await p.locator('.page-title h1').evaluate((el) => el.clientHeight < 100),
      width + ' 标题不能占满首屏',
    )
    await go('notices', '/notifications', '.notice-panel')
    await go('skills', '/skills', '.page-title h1')
  }
})

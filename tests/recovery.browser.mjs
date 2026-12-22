import { expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { btn, field, runBrowser, visit } from './browser-utils.mjs'

await runBrowser(
  'recovery',
  async ({ page, base, admin }) => {
    const p = await page(1280, 800)
    await p.clock.install()
    await p.route('**/api/session', (r) => r.abort('internetdisconnected'), { times: 1 })
    await p.goto(base + '/#/finance')
    await expect(p.locator('.splash')).toContainText('暂时无法连接')
    await btn(p, '重新连接').click()
    await field(p, '登录账号').fill(admin.username)
    await field(p, '登录密码').fill(admin.password)
    await p.route('**/api/workspace', (r) => r.abort('internetdisconnected'), { times: 1 })
    await btn(p, '登录').click()
    await expect(p.locator('.splash')).toContainText('暂时无法连接')
    await btn(p, '重新连接').click()
    await expect(p.locator('.page-title h1')).toHaveText('财务中心')
    const read = () => p.evaluate(async () => fetch('/api/workspace').then((r) => r.json()))
    const before = await read()
    const receipts = []
    // Send the first request through, then lose its response on the way back.
    await p.route('**/api/command', async (route) => {
      const { requestId, command } = route.request().postDataJSON()
      assert.equal(command.type, 'fund.credit')
      receipts.push(requestId)
      if (receipts.length === 1) {
        const reply = await route.fetch()
        assert.equal(reply.status(), 200)
        await reply.dispose()
        return route.abort('connectionreset')
      }
      return route.continue()
    })
    await btn(p, '模拟充值').click()
    await field(p, '充值金额（元）').fill('21.12')
    await btn(p, '确认模拟充值').click()
    await expect(p.locator('dialog')).toHaveCount(0)
    await expect(p.locator('tbody')).toContainText('21.12')
    const after = await read()
    assert.equal(receipts.length, 2)
    assert.ok(receipts[0] && receipts[0] === receipts[1])
    assert.equal(after.revision, before.revision + 1)
    assert.equal(after.data.balance, before.data.balance + 21.12)
    assert.equal(after.data.credits.length, 1)
    await p.unroute('**/api/command')
    await p.route('**/api/workspace', (r) => r.abort('internetdisconnected'), { times: 1 })
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(p.locator('.offline-notice')).toContainText('同步中断')
    await expect(p.locator('tbody')).toContainText('21.12')
    await btn(p, '重新连接').click()
    await expect(p.locator('.offline-notice')).toHaveCount(0)
    console.log('登录与首次加载失败后重连、显示旧数据、写入后丢失响应自动重试并只入账一次通过')
    await visit(p, base, '/publish', '.publish')
    await field(p, '任务名称').fill('持续编辑不丢失')
    const tick = async () => {
      const ping = p.waitForRequest('**/api/session')
      await p.clock.fastForward(31000)
      return (await ping).headers()['x-aw-background']
    }
    assert.equal(await tick(), undefined)
    assert.equal(await tick(), '1')
    await expect(field(p, '任务名称')).toHaveValue('持续编辑不丢失')
    console.log('真实输入维持活动会话，空闲轮询不延长登录时限通过')
  },
  'trial',
)

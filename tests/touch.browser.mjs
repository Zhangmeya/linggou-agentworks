import { expect } from '@playwright/test'
import { runBrowser, btn, visit } from './browser-utils.mjs'

await runBrowser('touch', async ({ page, base }) => {
  const p = await page(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const cdp = await p.context().newCDPSession(p)
  await visit(p, base, '/', '.home-metrics')
  await btn(p, '打开导航').tap()
  await p.locator('.sidebar').getByText('任务中心', { exact: true }).tap()
  await expect(p.locator('.task-table')).toBeVisible()
  await btn(p, '看板视图').tap()
  const switches = p.locator('.board-switch button')
  await expect(switches.nth(1)).toHaveAttribute('aria-pressed', 'true')
  const swipe = async (direction) => {
    const position = await p.locator('.lane:visible').boundingBox()
    const x = Math.round(position.x + position.width / 2),
      y = Math.round(position.y + 55)
    async function send(type, delta) {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + direction * delta, y, id: 1 }],
      })
    }
    await send('touchStart', -85)
    for (let i = -75; i < 86; i += 10) await send('touchMove', i)
    await send('touchEnd', 85)
  }
  await swipe(-1)
  await expect(switches.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await swipe(1)
  await expect(switches.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await switches.nth(0).tap()
  await expect(p.locator('.lane:visible .lane-empty')).toBeVisible()
  await switches.last().tap()
  await expect(p.locator('.lane:visible .kanban-card').first()).toContainText('已完成')
  await p.setViewportSize({ width: 844, height: 390 })
  await expect(p.locator('.lane:visible')).toHaveCount(4)
  await p.setViewportSize({ width: 390, height: 844 })
  await expect(switches.last()).toHaveAttribute('aria-pressed', 'true')
  await p.locator('.lane:visible .kanban-card a').first().tap()
  await expect(p.locator('.progress-summary')).toBeVisible()
  await btn(p, '返回').tap()
  await expect(switches).toHaveCount(4)
  await expect(switches.last()).toHaveAttribute('aria-pressed', 'true')
  await p.reload()
  await expect(switches.last()).toHaveAttribute('aria-pressed', 'true')
  await btn(p, '列表视图').tap()
  await expect(p.locator('.task-table')).toBeVisible()
  console.log('Chromium 触屏模拟通过，导航、点选看板、左右滑动、横竖屏切换、详情返回和列表切换')
})

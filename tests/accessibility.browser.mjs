import { expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from './axe.mjs'
import { runBrowser, btn, visit } from './browser-utils.mjs'

await runBrowser('accessibility', async ({ base, page, files }) => {
  const p = await page(1497, 840)
  await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' })
  const report = []
  async function scan(id) {
    await p.evaluate(() => document.fonts.ready)
    const issues = await check(p)
    report.push({ id, issues })
    console.log(id, issues.map((x) => x.id + ' ' + x.nodes.length).join(', ') || '通过')
  }
  for (const [name, selector] of [
    ['/', '.home-metrics'],
    ['/chat', '.chat-start'],
    ['/tasks', '.task-table'],
    ['/publish', '.publish'],
    ['/templates/tpl0', '.points'],
    ['/tasks/t0', '.candidates'],
    ['/tasks/t13', '.review-result'],
    ['/projects/p0', '.project-detail'],
    ['/projects', '.project-table'],
    ['/workers', '.worker-table'],
    ['/roles', '.role-table'],
    ['/finance', '.stats'],
    ['/join', '.join'],
  ]) {
    await visit(p, base, name, selector)
    await scan(name)
    if (name === '/tasks') {
      await btn(p, '看板视图').click()
      await expect(p.locator('.lane')).toHaveCount(4)
      await scan('board')
    }
    if (name === '/projects' || name === '/roles' || name === '/workers') {
      const action = name === '/projects' ? '新建项目' : name === '/roles' ? '新增角色' : '邀请零工'
      await btn(p, action).first().click()
      await expect(p.getByRole('dialog')).toBeVisible()
      await scan(action)
      await p.keyboard.press('Escape')
    }
  }
  await p.setViewportSize({ width: 360, height: 740 })
  await visit(p, base, '/', '.home-metrics')
  await btn(p, '打开导航').click()
  await expect(p.locator('.sidebar')).toBeVisible()
  await scan('手机导航')
  await expect(btn(p, '关闭导航')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(p.locator('.brand')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(p.locator('.profile')).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(p.locator('.user-menu .menu-action').first()).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(p.locator('.user-menu .menu-action').last()).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(p.locator('.profile')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(btn(p, '打开导航')).toBeFocused()
  await btn(p, '打开导航').click()
  await p.setViewportSize({ width: 1440, height: 900 })
  await expect(p.locator('main')).not.toHaveAttribute('inert', '')
  await btn(p, '待办与通知').click()
  await expect(p.locator('.bell-menu')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(btn(p, '待办与通知')).toBeFocused()
  await p.locator('.company').click()
  await btn(p, '交付趋势').click()
  await expect(p.locator('.trend-grid')).toBeVisible()
  await scan('交付趋势')
  console.log('导航、嵌套菜单、焦点恢复、宽窄屏切换和键盘操作通过')
  writeFileSync(join(files, 'audit.json'), JSON.stringify(report, null, 2))
  assert.equal(report.filter((r) => r.issues.length).length, 0, '自动检查仍有待处理的问题')
})

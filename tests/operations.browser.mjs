import { expect } from '@playwright/test'
import { runBrowser, btn, field, visit } from './browser-utils.mjs'

for (const [width, height] of [
  [1440, 900],
  [360, 780],
]) {
  await runBrowser('operations-' + width, async ({ base, page, capture }) => {
    const p = await page(width, height)
    const go = async (path, title) => {
      await visit(p, base, path, '.page-title h1')
      await expect(p.locator('.page-title h1')).toHaveText(title)
    }
    const click = (name) => btn(p, name).first().click()
    const confirm = async (label) => {
      await btn(p.getByRole('dialog'), label).click()
      await expect(p.getByRole('dialog')).toHaveCount(0)
    }
    const shot = async (id) => {
      await p.locator('#workspace').evaluate((el) => (el.scrollTop = 0))
      await capture(p, id)
    }
    await visit(p, base, '/notifications', '.notice-panel')
    await shot('01-notices')
    await click('未读')
    await click('全部已读')
    await expect(p.locator('.notice-panel')).toContainText('没有未读通知')
    await go('/tasks', '任务中心')
    await click('归档')
    await confirm('确认归档')
    await expect(p.locator('tbody')).not.toContainText('企业宣传片脚本策划')
    await visit(p, base, '/archive', 'tbody')
    await expect(p.locator('tbody')).toContainText('企业宣传片脚本策划')
    await shot('02-archive')
    await click('恢复')
    await expect(p.locator('.empty')).toBeVisible()
    await go('/disputes', '争议管理')
    await click('发起争议')
    await field(p, '关联任务').selectOption('t2')
    await field(p, '争议说明').fill('请确认首页设计的交付范围')
    await confirm('发起争议')
    await click('待处理')
    await expect(p.locator('tbody')).toContainText('请确认首页设计的交付范围')
    await shot('03-disputes')
    await click('处理')
    await field(p, '处理结果').fill('交付范围已确认')
    await confirm('确认解决')
    await click('已解决')
    await expect(p.locator('tbody')).toContainText('交付范围已确认')
    for (const [route, label, name, id] of [
      ['skills', '技能标签', '原型审校', '04-skills'],
      ['groups', '用户分组', '质量组', '05-groups'],
    ]) {
      await go('/' + route, label)
      await click('新增' + label)
      await field(p, label + '名称').fill(name)
      await confirm('保存')
      await expect(p.locator('tbody')).toContainText(name)
      await shot(id)
      await p.locator('.tools input').first().fill(name)
      await click('删除')
      await confirm('确认删除')
      await p.locator('.tools input').first().fill(name)
      await expect(p.locator('.empty')).toBeVisible()
    }
    for (const [route, label, kind, id] of [
      ['agents', '智能体管理', '智能体', '06-agents'],
      ['models', '模型配置', '模型', '07-models'],
      ['api', 'API接入', '接口', '08-api'],
    ]) {
      await go('/' + route, label)
      if (route !== 'api') {
        await click('停用')
        await expect(p.locator('tbody')).toContainText('已停用')
        await visit(p, base, '/chat', '.composer')
        await expect(p.locator('.composer textarea')).toBeDisabled()
        await go('/' + route, label)
        await click('启用')
        await expect(p.locator('tbody')).toContainText('已启用')
      }
      await click('登记' + kind)
      await field(p, kind + '名称').fill('交付审校' + kind)
      await field(p, '用途说明').fill('跟踪交付进度与验收结果')
      await confirm('保存')
      await expect(p.locator('tbody')).toContainText('已登记')
      await shot(id)
      await click('编辑')
      await field(p, '用途说明').fill('跟踪验收结果')
      await confirm('保存')
      await expect(p.locator('tbody')).toContainText('跟踪验收结果')
    }
    await visit(p, base, '/chat', '.composer')
    await p.locator('textarea').fill('有哪些逾期的任务？')
    await click('发送')
    await expect(p.locator('.chatting article')).toContainText('校园告警联动测试')
    await shot('09-chat')
    await click('新建对话')
    await click('历史对话')
    await expect(p.getByRole('dialog')).toContainText('逾期的任务')
    await shot('10-history')
    await click('关闭')
    await go('/finance', '财务中心')
    await click('模拟充值')
    await field(p, '充值金额（元）').fill('123.01')
    await confirm('确认模拟充值')
    await expect(p.locator('tbody')).toContainText('123.01')
    await shot('11-credit')
    await go('/projects/p0', /^CN003515P-某校园可视化安保系统项目.*进行中.*有风险/)
    await click('AI 分析项目')
    await expect(p.getByRole('dialog')).toContainText('项目')
    await shot('12-analysis')
    await click('关闭')
    await visit(p, base, '/tasks/missing', '.empty')
    await p.locator('.empty a').click()
    await expect(p.locator('.task-table')).toBeVisible()
  })
}

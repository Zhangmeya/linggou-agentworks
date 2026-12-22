import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, view } from './ui-utils.mjs'

test('运营页面 · 打卡、日志附件、检查点、退回重交、争议暂停、处理后验收及结算', async (ctx) => {
  const { see, wait, press, find, buttons, set, goto, modal, close, state, fireEvent } = await view(
    ctx,
    await demo(ctx),
    '/tasks/t2',
  )
  await see('.execution')
  press('工作打卡')
  set('备注', '到达现场', await modal('工作打卡'))
  await close('确认')
  await see('.detail-grid', '到达现场')
  press('添加日志')
  const log = await modal('添加工作日志')
  press('确认', log)
  await see('dialog [role="alert"]', '请添加说明或附件')
  const file = new File(['第一版内容'], '第一版说明.txt', { type: 'text/plain' })
  fireEvent.change(find('dialog input[type=file]'), { target: { files: [file] } })
  await see('dialog .attachments', '第一版说明.txt')
  set('工作内容', '已核对首页原型', log)
  await close('确认')
  await see('.timeline', '已核对首页原型')
  const link = await see('.timeline a', '第一版说明.txt')
  const response = await fetch(link.href)
  assert.equal(await response.text(), '第一版内容')
  async function handIn(desc) {
    for (let n = 0; n < 50 && buttons('确认检查点').length; n++) {
      press('确认检查点')
      await modal('确认检查点')
      await close('确认')
    }
    press('提交验收')
    set('交付说明', desc, await modal('提交验收'))
    await close('确认')
    await see('.review-result', desc)
  }
  await handIn('初版成果')
  press('退回修改')
  set('修改要求', '请增加键盘导航', await modal('退回修改'))
  await close('确认')
  await see('.timeline', '请增加键盘导航')
  await handIn('终稿成果')
  await goto('/disputes', '.page-title h1', '争议管理')
  press('发起争议')
  const dispute = await modal('发起争议')
  set('关联任务', 't2', dispute)
  set('争议说明', '请核实本次交付范围', dispute)
  await close('发起争议')
  press('待处理')
  await see('tbody', '请核实本次交付范围')
  await goto('/tasks/t2', '.review-result')
  assert.equal(buttons('验收通过')[0].disabled, true)
  await goto('/disputes', 'tbody', '请核实本次交付范围')
  press('处理')
  set('处理结果', '已协商一致', await modal('处理争议'))
  await close('确认解决')
  press('已解决')
  await see('tbody', '已协商一致')
  await goto('/tasks/t2', '.review-result')
  press('验收通过')
  await modal('验收通过')
  await close('确认')
  await wait(() => buttons('确认付款').length)
  press('确认付款')
  await modal('确认付款')
  await close('确认模拟付款')
  const data = (await state()).data
  assert.equal(data.tasks.find((t) => t.id === 't2').state, '已完成')
  assert.equal(data.payments.filter((x) => x.taskId === 't2').length, 1)
  assert.ok(data.disputes.some((d) => d.taskId === 't2' && d.result === '已协商一致'))
})

test('运营页面 · 已读通知、任务归档恢复、结算筛选导出、发票草稿与登记锁定', async (ctx) => {
  const { see, wait, press, find, set, goto, modal, close, state, download, all } = await view(
    ctx,
    await demo(ctx),
    '/notifications',
  )
  await see('.notice-panel')
  press('未读')
  await see('.notice-row')
  press('全部已读')
  await see('.empty', '没有未读通知')
  assert.ok((await state()).data.notices.every((n) => n.read))
  await goto('/tasks', '.task-table')
  press('归档', find('.task-table tbody tr'))
  await modal('归档任务')
  await close('确认归档')
  await goto('/archive', 'tbody', '企业宣传片脚本策划')
  press('恢复')
  await wait(() => !find('tbody tr'))
  await goto('/finance', '.page-title h1', '财务中心')
  press('待结算')
  set(find('.filters input'), '样片')
  assert.equal(all('tbody tr').length, 1)
  press('导出明细')
  const file = await download()
  assert.ok(file.body.includes('样片制作'))
  assert.ok(file.body.includes('待结算'))
  assert.equal(file.body.split('\r\n').length, 2)
  press('资金流水')
  assert.equal(find('.filters input').value, '')
  press('发票管理')
  await see('.page-title h1', '发票管理')
  press('新增登记')
  const bill = await modal('发票登记')
  const choice = find('select', bill)
  set(choice, choice.options[1].value)
  set('发票抬头', '内测账单一', bill)
  await close('保存草稿')
  press('草稿')
  await see('tbody', '内测账单一')
  press('编辑')
  const edit = await modal('发票登记')
  set('发票抬头', '内测账单修订', edit)
  press(find('input[type=checkbox]', edit))
  await close('确认登记')
  press('已登记')
  await see('tbody', '内测账单修订')
  assert.equal(all('tbody button').length, 0)
  assert.equal((await state()).data.invoices[0].state, '已登记')
})

test('运营页面 · 技能、分组、成员、引用保护、模型和智能体开关、接口登记、异常路由', async (ctx) => {
  const { see, wait, press, find, set, goto, modal, close, state, buttons } = await view(
    ctx,
    await demo(ctx),
    '/skills',
  )
  for (const [path, label, value] of [
    ['skills', '技能标签', '原型验收'],
    ['groups', '用户分组', '质量组'],
  ]) {
    await goto('/' + path, '.page-title h1', label)
    press('新增' + label)
    set(label + '名称', value, await modal('新增' + label))
    await close('保存')
    await see('tbody', value)
    if (path === 'skills') {
      set(find('.tools input'), value)
      press('删除')
      await modal('删除' + label)
      await close('确认删除')
      assert.ok(!(await state()).data.skills.includes(value))
      set(find('.tools input'), value)
      await see('.empty')
    }
  }
  await goto('/members', '.page-title h1', '成员与权限')
  press('新增成员')
  const form = await modal('新增成员')
  set('姓名', '品质主管', form)
  set('所属用户组', '质量组', form)
  await close('保存')
  set(find('.filters input'), '品质')
  await see('tbody', '品质主管')
  press('编辑')
  set('姓名', '品质主管乙', await modal('编辑成员'))
  await close('保存')
  await see('tbody', '品质主管乙')
  await goto('/groups', '.page-title h1', '用户分组')
  set(find('.tools input'), '质量组')
  press('删除')
  const removal = await modal('删除用户分组')
  press('确认删除', removal)
  await see('dialog [role="alert"]', '使用中')
  await close()
  for (const [path, title, kind] of [
    ['agents', '智能体管理', '智能体'],
    ['models', '模型配置', '模型'],
    ['api', 'API接入', '接口'],
  ]) {
    await goto('/' + path, '.page-title h1', title)
    if (path !== 'api') {
      press('停用')
      await see('tbody', '已停用')
      await goto('/chat', '.composer')
      assert.ok(find('textarea').disabled)
      await goto('/tasks/t0', '.candidates')
      assert.equal(buttons('AI 分析任务')[0].disabled, true)
      await goto('/' + path, '.page-title h1', title)
      press('启用')
      await see('tbody', '已启用')
    }
    press('登记' + kind)
    const register = await modal('登记' + kind)
    set(kind + '名称', '交付校验' + kind, register)
    set('用途说明', '交付过程配置项', register)
    await close('保存')
    await see('tbody', '已登记')
    press('编辑')
    set('用途说明', '先行评审', await modal('编辑' + kind))
    await close('保存')
    await see('tbody', '先行评审')
  }
  const s = await state()
  assert.equal(s.data.settings.filter((x) => x.desc === '先行评审').length, 3)
  await goto('/tasks/missing', '.empty', '找不到此任务')
  await goto('/projects/missing', '.empty', '找不到此项目')
  await goto('/unknown', '.empty', '找不到此页面')
  press(find('.empty a'))
  await wait(() => find('.dashboard'))
})

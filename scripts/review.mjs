import { readFileSync, copyFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { reviewDir as report, releaseVersion } from './release-utils.mjs'
import assert from 'node:assert/strict'

const read = (f) => readFileSync(f, 'utf8')
const copy = (from, to) => {
  const file = join(report, to)
  mkdirSync(dirname(file), { recursive: true })
  copyFileSync(from, file)
  return to
}
const titleMap = read('docs/Pixso逐页核对.md')
  .split(/\r?\n/)
  .filter((l) => /^\| \d\d \|/.test(l))
  .map((l) =>
    l
      .split('|')
      .slice(1, -1)
      .map((t) => t.trim().replaceAll(String.fromCharCode(96), '')),
  )
assert.equal(titleMap.length, 22)
const widths = ['design', '1500x920', '1497x840', '1280x720', '1024x768', '390x844', '360x780', '320x640']
copy('public/brand.svg', 'screens/brand.svg')
const visual = resolve('test-results/visual')
let browser = ''
const all = []
function load(folder) {
  const { version, screens, issues, browser: runtime } = JSON.parse(read(join(visual, folder, 'check.json')))
  assert.equal('v' + version, releaseVersion)
  assert.deepEqual(issues, [])
  assert.ok(!browser || browser === runtime)
  browser = runtime
  return screens.map((screen) => {
    assert.deepEqual(screen.oversize, [])
    const file = folder + '/' + screen.id + '.png'
    const src = copy(join(visual, file), 'screens/' + file)
    const frame = { src, width: screen.width, height: screen.height, table: screen.tables.some((px) => px > 2) }
    all.push(frame)
    return { id: screen.id, frame }
  })
}
const series = widths.map((label) => load('pages-' + label))
const screens = titleMap.map(([id, title, entry, notes], i) => {
  const views = series.map((items) => {
    assert.equal(items.length, 22)
    assert.ok(items[i].id.startsWith(id + '-'))
    return items[i].frame
  })
  const reference = copy('test-results/pixso/design-' + id + '.png', 'screens/pixso/' + id + '.png')
  const { clip } = JSON.parse(read('test-results/pixso/' + id + '.json'))
  assert.equal(clip.width, views[0].width)
  assert.equal(clip.height, views[0].height)
  return { id, title, entry, notes, group: 'Pixso 设计页', reference, views }
})
const more = [
  '通知与待办',
  '归档记录',
  '争议处理',
  '技能标签',
  '用户分组',
  '智能体管理',
  '模型配置',
  'API 接入',
  '助手回答',
  '历史对话',
  '模拟充值',
  'AI 分析项目',
]
const operations = [load('operations-1440'), load('operations-360')]
const expected = [
  'notices',
  'archive',
  'disputes',
  'skills',
  'groups',
  'agents',
  'models',
  'api',
  'chat',
  'history',
  'credit',
  'analysis',
]
for (const [i, title] of more.entries()) {
  assert.equal(operations[0][i].id, String(i + 1).padStart(2, '0') + '-' + expected[i])
  assert.equal(operations[0][i].id, operations[1][i].id)
  screens.push({
    id: 'B' + String(i + 1).padStart(2, '0'),
    title,
    group: '补充业务页',
    entry: '企业工作区',
    notes: '在样例数据中实际操作并截图。该状态未提供独立 Pixso 画板。',
    views: operations.map((rows) => rows[i].frame),
  })
}
const captions = [
  '登录企业交付空间',
  '手机登录',
  '成员与权限',
  '账号管理',
  '成员激活',
  '手机激活',
  '零工报名',
  '窄屏报名',
  '我的任务',
  '零工资料与作品',
  '指派后执行任务',
  '负责人验收',
  '财务模拟结算',
  '发票登记',
  '零工查看完成结果',
  '账号操作记录',
]
const trial = load('trial')
assert.equal(trial.length, captions.length)
assert.deepEqual(
  trial.map(({ id }) => id.slice(3)),
  [
    'login',
    'login-mobile',
    'members',
    'accounts',
    'activation',
    'activation-mobile',
    'join',
    'join-compact',
    'worker',
    'profile',
    'assigned',
    'review',
    'finance',
    'invoice',
    'done',
    'history',
  ],
)
trial.forEach((row, i) =>
  screens.push({
    id: 'T' + String(i + 1).padStart(2, '0'),
    title: captions[i],
    group: '内测账号流程',
    entry: '四角色内测',
    notes: '从空白工作区开始，使用独立账号操作。页面中均为测试数据，充值、付款与发票为模拟记录。',
    views: [row.frame],
  }),
)
const data = { screens, browser, count: all.length, version: releaseVersion }
const content = read('scripts/review.html').replace('/*REVIEW_DATA*/', () =>
  JSON.stringify(data).replaceAll('<', '\\u003c'),
)
writeFileSync(join(report, '逐页对照.html'), content)
console.log(
  '对照页已生成',
  join(report, '逐页对照.html'),
  screens.length + ' 个状态，' + all.length + ' 张浏览器实测图及 22 张原稿',
)

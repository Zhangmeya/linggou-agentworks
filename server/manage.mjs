import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initTrial, passwordHash, resetPassword } from './auth.mjs'
import { database, ensure, transaction } from './store.mjs'
import { checkDatabase, makeBackup, restoreBackup, pruneUploads } from './maintenance.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const [action, ...args] = process.argv.slice(2)
const options = new Map()
const value = (flag, fallback = '') => options.get(flag) ?? fallback
const specific = {
  init: ['--username', '--name', '--company', '--samples'],
  reset: ['--username'],
  verify: [],
  backup: [],
  restore: [],
  prune: ['--days', '--apply'],
}
function argumentsFor(cmd) {
  if (!Object.hasOwn(specific, cmd)) return
  const file = cmd === 'backup' || cmd === 'restore'
  if (file) ensure(args[0]?.trim() && !args[0].startsWith('-'), 400, '请指定备份文件的完整路径')
  for (let i = file ? 1 : 0; i < args.length; i++) {
    const flag = args[i]
    ensure(flag === '--data' || specific[cmd].includes(flag), 400, '存在未知参数，请通过 help 检查命令')
    ensure(!options.has(flag), 400, '参数重复 ' + flag)
    if (flag === '--apply' || flag === '--samples') options.set(flag, true)
    else {
      const arg = args[++i]
      ensure(arg?.trim() && !arg.startsWith('--'), 400, '缺少参数值 ' + flag)
      options.set(flag, arg)
    }
  }
}
async function password() {
  if (process.env.AGENTWORKS_INIT_PASSWORD) {
    const pw = process.env.AGENTWORKS_INIT_PASSWORD
    delete process.env.AGENTWORKS_INIT_PASSWORD
    return pw
  }
  ensure(process.stdin.isTTY, 400, '请在交互终端输入密码')
  const silent = new Writable({
    write(chunk, encoding, done) {
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, terminal: true, output: silent, historySize: 0 })
  try {
    process.stdout.write('请输入新密码（12 至 128 位，输入不回显） ')
    const pw = await rl.question('')
    process.stdout.write('\n请再次输入 ')
    const repeat = await rl.question('')
    process.stdout.write('\n')
    ensure(pw === repeat, 422, '两次输入的密码不同')
    return pw
  } finally {
    rl.close()
  }
}
async function main() {
  argumentsFor(action)
  const folder = resolve(root, value('--data', process.env.AGENTWORKS_DATA || '.trial'))
  const source = resolve(folder, 'workspace.sqlite')
  const username = value('--username', 'admin')
  const samples = options.has('--samples')
  if (action === 'init') {
    const company = value('--company', '灵构智能')
    const name = value('--name', '企业管理员')
    await initTrial(folder, { username, password: await password(), name, company, samples })
    console.log('内测工作区已初始化', folder, samples ? '含演练样例' : '空白业务库')
  } else if (action === 'reset') {
    ensure(options.has('--username'), 422, '请使用 --username 指定需重设密码的账号')
    const hash = await passwordHash(await password())
    const db = database(folder, true)
    try {
      transaction(db, () => resetPassword(db, username, hash))
    } finally {
      db.close()
    }
    console.log('密码已重设，旧会话已失效')
  } else if (action === 'verify') {
    console.log('数据校验通过', checkDatabase(source))
  } else if (action === 'backup' || action === 'restore') {
    const file = resolve(args[0])
    if (action === 'backup') console.log('备份完成', file, makeBackup(source, file))
    else console.log('已恢复到新目录', folder, restoreBackup(file, folder))
  } else if (action === 'prune') {
    const db = database(folder, true)
    try {
      console.log('未引用的历史附件', pruneUploads(db, Number(value('--days', '30')), options.has('--apply')))
    } finally {
      db.close()
    }
  } else {
    console.log(
      'node runtime/manage.mjs init [--company 企业名] [--name 姓名] [--username admin] [--samples]\n备份 backup 文件路径\n恢复 restore 文件路径 --data 新目录\n校验 verify\n重置密码 reset --username 账号\n检查未引用附件 prune [--days 30] [--apply]\n所有命令可用 --data 指定数据目录。',
    )
    if (action && !['--help', 'help'].includes(action)) process.exitCode = 1
  }
}
try {
  await main()
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}

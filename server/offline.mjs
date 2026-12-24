import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { makeServer } from './http.mjs'
import { bindBrowser } from './loopback.mjs'
import { checkDatabase, makeBackup, restoreBackup } from './maintenance.mjs'
import { passwordHash, resetPassword } from './auth.mjs'
import { database, transaction } from './store.mjs'
import { version } from '../domain/constants.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const win = process.platform === 'win32'
const personal = win
  ? process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local')
  : process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
const home = resolve(process.env.AW_OFFLINE_HOME || join(personal, 'LinggouAgentWorks', 'Offline'))
const dist = join(root, 'dist')
const stateFile = join(home, 'running.json')
const dataFile = join(home, 'current.json')
const backups = join(home, 'backups')
const command = process.argv[2] || 'start'
const mode = command === 'sample' ? 'sample' : 'work'
const noOpen = process.argv.includes('--no-open') || process.env.AW_OFFLINE_NO_OPEN === '1'
const localhost = '127.0.0.1'
const link = (port) => 'http://' + localhost + ':' + port
const stamp = () =>
  new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, '')
    .slice(0, 14)
const fail = (message) => {
  throw Error(message)
}
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const atomic = (path, contents) => {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(contents, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  renameSync(temp, path)
}

function workspace() {
  const key = existsSync(dataFile) ? read(dataFile).active : 'main'
  if (!/^(main|restored-\d{14}-[a-f0-9]{8})$/.test(key)) fail('当前工作区记录无效，请从已校验的备份恢复')
  const base = join(home, 'workspaces', key)
  if (key !== 'main' && !existsSync(join(base, 'workspace.sqlite')))
    fail('已恢复的工作区文件缺失，请检查本机数据目录')
  return base
}
const source = () => join(workspace(), 'workspace.sqlite')
let lease
function lock() {
  if (lease) return true
  const db = new DatabaseSync(join(home, 'service.lock'))
  try {
    db.exec('BEGIN EXCLUSIVE')
    lease = db
    return true
  } catch (error) {
    db.close()
    if (error.errcode === 5 || /locked/.test(error.message)) return false
    throw error
  }
}
function unlock() {
  if (lease) {
    lease.close()
    lease = undefined
  }
}
function startBrowser(url) {
  if (noOpen || (!win && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)) return
  const browser = spawn(win ? 'explorer.exe' : 'xdg-open', [url], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  })
  browser.once('error', () => console.log('请在浏览器打开 ' + url))
  browser.unref()
}
const goodPort = (port) => Number.isInteger(port) && port >= 1024 && port <= 65535
async function running() {
  try {
    const info = read(stateFile)
    if (!goodPort(info.work) || !goodPort(info.sample) || !/^[a-f0-9]{64}$/.test(info.control)) return null
    const resp = await fetch(link(info.work) + '/api/health', {
      redirect: 'error',
      signal: AbortSignal.timeout(1200),
    })
    if (!resp.ok) return null
    const current = await resp.json()
    return current?.name === 'linggou-agentworks' && current.offline && current.instance === info.instance
      ? info
      : null
  } catch {
    return null
  }
}
async function stop() {
  if (lock()) {
    unlock()
    console.log('本机离线服务未运行。')
    return
  }
  const info = await running()
  if (!info) fail('当前工作区正忙，请稍后重试。')
  const origin = link(info.work)
  const response = await fetch(origin + '/api/offline/stop', {
    method: 'POST',
    headers: { origin, 'x-aw-control': info.control },
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
  })
  if (!response.ok) fail('无法停止，请在启动窗口按 Ctrl+C。')
  for (let i = 0; i < 60; i++) {
    if (lock()) {
      unlock()
      console.log('离线服务已停止，工作区数据已保留。')
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  fail('服务仍在处理请求，请稍后再检查。')
}
function backup() {
  if (!existsSync(source())) fail('还没有本机工作区，请先开通。体验样例与个人工作区分别保存。')
  const filename = 'AgentWorks-' + stamp() + '-' + randomUUID().slice(0, 8) + '.sqlite'
  const file = join(backups, filename)
  const summary = makeBackup(source(), file)
  return { filename, file, summary }
}
async function launch() {
  if (!lock()) {
    for (let i = 0; i < 24; i++) {
      const info = await running()
      if (info) {
        const url = link(info[mode])
        console.log('已在运行，请打开 ' + url)
        startBrowser(url)
        return
      }
      await new Promise((r) => setTimeout(r, 160))
    }
    fail('本机工作区正在启动或维护，请稍后重试。')
  }
  const servers = []
  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    await Promise.all(servers.map((s) => new Promise((done) => s.close(done))))
    unlock()
    console.log('离线工作区已关闭。')
  }
  try {
    if (!existsSync(join(dist, 'index.html'))) fail('未找到前端资源，请完整解压离线包后再启动。')
    const workPort = Number(process.env.AW_OFFLINE_PORT || 5196)
    if (!goodPort(workPort) || workPort === 65535) fail('本机端口无效')
    let last = {}
    try {
      last = read(stateFile)
    } catch {}
    const info = { control: randomBytes(32).toString('hex'), instance: randomUUID(), version }
    const make = (work) =>
      makeServer({
        dist,
        trial: work,
        folder: work ? workspace() : join(home, 'practice'),
        offline: {
          ...info,
          other: () => link(work ? info.sample : info.work),
          backup,
          stop: () => setImmediate(shutdown),
        },
      })
    const server = make(true)
    servers.push(server)
    info.work = await bindBrowser(
      server,
      !process.env.AW_OFFLINE_PORT && goodPort(last.work) ? last.work : workPort,
    )
    const samples = make(false)
    servers.push(samples)
    info.sample = await bindBrowser(
      samples,
      !process.env.AW_OFFLINE_PORT && goodPort(last.sample) ? last.sample : workPort + 1,
    )
    atomic(stateFile, info)
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown)
    console.log('\n  灵构智能灵工平台  ·  离线版 v' + version)
    console.log('\n  本机工作区    ' + link(info.work) + '/\n  体验样例      ' + link(info.sample) + '/')
    console.log('\n  数据保存在    ' + home)
    console.log('\n  请保留此窗口。使用结束后按 Ctrl+C，或运行离线包内的停止工具。\n')
    startBrowser(link(info[mode]) + '/')
  } catch (error) {
    await shutdown()
    throw error
  }
}

function listBackups() {
  if (!existsSync(backups)) return []
  return readdirSync(backups, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.sqlite'))
    .map((f) => f.name)
    .sort()
    .reverse()
}
async function restore(path, allow = false) {
  if (!lock()) fail('恢复前请先停止本机离线服务。')
  try {
    if (!path) {
      const files = listBackups()
      if (!files.length) fail('暂无备份。可将其他电脑保存的 .sqlite 备份文件放入 ' + backups)
      const prompt = createInterface({ input: process.stdin, output: process.stdout })
      try {
        console.log('选择需要恢复的本机备份，原工作区会保留。')
        files.forEach((f, i) => console.log('  ' + (i + 1) + '  ' + f))
        const choice = await prompt.question('输入序号，直接按回车取消  ')
        if (!choice.trim()) return
        const filename = files[Number(choice.trim()) - 1]
        if (!filename) fail('备份序号不正确。')
        path = join(backups, filename)
        const summary = checkDatabase(path)
        console.log(
          '项目 ' + summary.projects + ' 项，任务 ' + summary.tasks + ' 项，附件 ' + summary.files + ' 个。',
        )
        allow = (await prompt.question('恢复后请用备份时的账号和密码登录。输入 YES 继续  ')).trim() === 'YES'
        if (!allow) return
      } finally {
        prompt.close()
      }
    }
    if (!allow) fail('请使用管理菜单确认恢复，或明确添加 --confirm')
    const file = resolve(path)
    checkDatabase(file)
    const current = workspace()
    if (existsSync(join(current, 'workspace.sqlite'))) console.log('已备份切换前的工作区  ' + backup().file)
    const active = 'restored-' + stamp() + '-' + randomUUID().slice(0, 8)
    const location = join(home, 'workspaces', active)
    const summary = restoreBackup(file, location)
    atomic(dataFile, { active })
    console.log('恢复完成。请重新打开离线版，使用备份时的账号密码。', summary)
  } finally {
    unlock()
  }
}
async function reset() {
  if (!lock()) fail('重设密码前请先停止服务。')
  try {
    if (!process.stdin.isTTY) fail('请在本机的管理菜单中操作。')
    if (!existsSync(source())) fail('还没有本机工作区。')
    const silent = new Writable({
      write(chunk, enc, cb) {
        cb()
      },
    })
    const ask = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 })
    let password
    try {
      process.stdout.write('为本机管理员设置新密码（12 至 128 位，输入时不显示）  ')
      password = await ask.question('')
      process.stdout.write('\n请再次输入  ')
      if (password !== (await ask.question(''))) fail('两次密码不一致。')
    } finally {
      ask.close()
      console.log()
    }
    const hash = await passwordHash(password)
    const db = database(workspace(), true)
    try {
      const user = db.prepare("SELECT username FROM accounts WHERE id='user0'").get()
      transaction(db, () => resetPassword(db, user.username, hash))
      console.log('管理员密码已重设，旧会话已失效。')
    } finally {
      db.close()
    }
  } finally {
    unlock()
  }
}
function printBackup() {
  const { file, summary } = backup()
  console.log(
    '备份完成  ' +
      file +
      '\n项目 ' +
      summary.projects +
      ' 项，任务 ' +
      summary.tasks +
      ' 项，附件 ' +
      summary.files +
      ' 个。',
  )
}
function showFolder() {
  mkdirSync(backups, { recursive: true, mode: 0o700 })
  console.log('备份目录  ' + backups)
  if (noOpen || (!win && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)) return
  const open = spawn(win ? 'explorer.exe' : 'xdg-open', [backups], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  })
  open.on('error', () => console.log('请手动打开上面的目录。'))
  open.unref()
}
async function menu() {
  console.log('\n  灵构智能灵工平台  ·  离线数据管理\n')
  console.log(
    '  1  备份本机工作区\n  2  打开备份目录\n  3  检查数据完整性\n  4  从备份恢复\n  5  重设管理员密码\n  6  停止离线服务\n',
  )
  console.log('  数据保存在 ' + home + '\n')
  const input = createInterface({ input: process.stdin, output: process.stdout })
  let option
  try {
    option = (await input.question('输入序号，直接按回车退出  ')).trim()
  } finally {
    input.close()
  }
  if (option === '1') printBackup()
  else if (option === '2') showFolder()
  else if (option === '3') console.log('数据检查通过', checkDatabase(source()))
  else if (option === '4') await restore()
  else if (option === '5') await reset()
  else if (option === '6') await stop()
  else if (option) fail('无效选项。')
}
try {
  if ((win && home.startsWith('\\\\')) || !isAbsolute(home)) fail('请使用本地磁盘保存离线工作区。')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  if (command === 'start' || command === 'sample') await launch()
  else if (command === 'backup') printBackup()
  else if (command === 'stop') await stop()
  else if (command === 'restore') await restore(process.argv[3], process.argv[4] === '--confirm')
  else if (command === 'verify') console.log('数据检查通过', checkDatabase(source()))
  else if (command === 'manage') await menu()
  else if (command === 'reset') await reset()
  else if (command === 'folder') showFolder()
  else fail('支持 start、sample、stop、manage、backup、verify、restore、reset 和 folder')
} catch (error) {
  unlock()
  console.error('离线工作区  ' + error.message)
  process.exitCode = 1
}

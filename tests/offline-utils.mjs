import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const win = process.platform === 'win32'
const emulated = !!process.env.AW_EMULATED
const timeout = emulated ? 180000 : 16000
const root = resolve(process.env.AW_OFFLINE_PACKAGE || 'test-results/offline-build')
const entry = join(root, 'runtime', 'offline.mjs')
const packaged = join(root, 'bin', win ? 'node.exe' : 'node')
const binary = existsSync(packaged) ? packaged : process.execPath
const runners = { start: '启动灵构智能.cmd', sample: '体验样例.cmd', manage: '数据管理.cmd', stop: '停止服务.cmd' }

function invoke(home, port, args, viaLauncher) {
  const action = args[0]
  const useLauncher = viaLauncher && existsSync(packaged) && (!win || runners[action])
  const tool = useLauncher ? (win ? process.env.ComSpec : join(root, 'agentworks.sh')) : binary
  const argv = useLauncher
    ? win
      ? ['/d', '/c', runners[action]]
      : args
    : ['--disable-warning=ExperimentalWarning', entry, ...args]
  const env = { ...process.env, AW_OFFLINE_HOME: home, AW_OFFLINE_NO_OPEN: '1' }
  if (port) env.AW_OFFLINE_PORT = String(port)
  else delete env.AW_OFFLINE_PORT
  const child = spawn(tool, argv, { cwd: root, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (data) => (output += data))
  }
  const done = once(child, 'close').then(([code]) => ({ code, output }))
  return { child, done, read: () => output }
}
export async function cli(home, args, expected = 0, input = '', viaLauncher = true) {
  const { child, done } = invoke(home, 0, args, viaLauncher)
  child.stdin.end(input)
  const timer = setTimeout(() => child.kill(), timeout)
  try {
    const result = await done
    assert.equal(result.code, expected, args[0] + ' ' + result.output.slice(-800))
    return result.output
  } finally {
    clearTimeout(timer)
  }
}

export async function offlineService(home, { port, action = 'start', reuse = false, viaLauncher = true } = {}) {
  if (!port && !reuse) {
    const probe = createServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    port = probe.address().port
    await new Promise((r) => probe.close(r))
    if (port === 65535) port = 5196
  }
  const info = join(home, 'running.json')
  const instance = existsSync(info) ? JSON.parse(readFileSync(info, 'utf8')).instance : null
  const { child, done, read } = invoke(home, port, [action], viaLauncher)
  const stop = async (abrupt = false) => {
    if (child.exitCode !== null || child.signalCode !== null) return
    if (abrupt) {
      assert.equal(viaLauncher, false)
      child.kill('SIGKILL')
      await done
      return
    }
    const msg = await cli(home, ['stop'])
    assert.match(msg, /已停止/)
    const timer = setTimeout(() => child.kill(), timeout)
    try {
      const { code, output } = await done
      assert.equal(code, 0, output.slice(-600))
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    const until = Date.now() + timeout
    while (Date.now() < until) {
      if (child.exitCode !== null) throw Error('服务意外退出 ' + read().slice(-600))
      if (existsSync(info)) {
        const state = JSON.parse(readFileSync(info, 'utf8'))
        if (state.instance !== instance) {
          const work = 'http://127.0.0.1:' + state.work
          const sample = 'http://127.0.0.1:' + state.sample
          const ready = await fetch(work + '/api/ready').then((r) => r.json())
          assert.equal(ready.offline, true)
          assert.equal(ready.instance, state.instance)
          assert.equal(ready.mode, 'trial')
          assert.equal((await fetch(sample + '/api/ready').then((r) => r.json())).mode, 'demo')
          return { base: work, sample, ready, stop, child, done }
        }
      }
      await delay(emulated ? 250 : 70)
    }
    throw Error('离线服务未启动 ' + read().slice(-600))
  } catch (error) {
    if (child.exitCode === null) await stop().catch(() => child.kill())
    throw error
  }
}

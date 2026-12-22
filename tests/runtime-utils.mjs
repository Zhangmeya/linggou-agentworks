import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'

export function tmp(prefix) {
  const parent = resolve('test-results')
  mkdirSync(parent, { recursive: true })
  return mkdtempSync(join(parent, prefix))
}
export const output = resolve(process.env.AW_CANDIDATE ? 'test-results/candidate' : '.')
export const owner = () => ({
  username: 'admin',
  password: randomBytes(24).toString('hex'),
  company: '灵构企业内测',
  name: '陆宁',
})
export async function manage(root, folder, args, pw = '', expected = 0) {
  const proc = spawn(process.execPath, [join(root, 'runtime/manage.mjs'), ...args, '--data', folder], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, AGENTWORKS_INIT_PASSWORD: pw },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', (v) => (logs += v.toString()))
  const [exit] = await once(proc, 'close')
  if (pw) assert.ok(!logs.includes(pw))
  assert.equal(exit, expected, logs)
  return logs
}
export async function service(root = output, folder = tmp('qa-service-'), mode = 'demo', origin = '') {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((done) => probe.close(done))
  const base = 'http://127.0.0.1:' + port
  const proc = spawn(process.execPath, [join(root, 'runtime/' + (mode === 'demo' ? 'start' : 'trial') + '.mjs')], {
    cwd: root,
    windowsHide: true,
    env: {
      ...process.env,
      AGENTWORKS_DATA: folder,
      AGENTWORKS_PORT: String(port),
      AGENTWORKS_ORIGIN: origin,
      AGENTWORKS_INIT_PASSWORD: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', (chunk) => (logs += chunk.toString()))
  const stop = async (abrupt = false) => {
    if (proc.exitCode === null && proc.signalCode === null) {
      const end = once(proc, 'exit')
      proc.kill(abrupt ? 'SIGKILL' : 'SIGTERM')
      await end
    }
  }
  try {
    for (let n = 0; n < (process.env.AW_EMULATED ? 2400 : 400) && proc.exitCode === null; n++) {
      if (logs.includes(origin || base)) break
      await delay(50)
    }
    assert.ok(logs.includes(origin || base), '工作区启动失败 ' + logs)
    const ready = await fetch(base + '/api/ready').then((r) => r.json())
    assert.ok(ready.ok && ready.mode === mode)
    return { base, stop, ready }
  } catch (e) {
    await stop()
    throw e
  }
}

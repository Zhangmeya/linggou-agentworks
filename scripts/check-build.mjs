import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Verify the bundled server in a separate database and on a free loopback port.
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const base = 'http://127.0.0.1:' + port
const root = resolve('test-results')
mkdirSync(root, { recursive: true })
const data = mkdtempSync(join(root, 'built-'))
const runtime = resolve(
  process.env.AW_CANDIDATE ? 'test-results/candidate/runtime/start.mjs' : 'runtime/start.mjs',
)
const script = readFileSync(runtime, 'utf8')
assert.doesNotMatch(script, /^import .+ from ["'](?!node:)/m)
const service = spawn(process.execPath, [runtime], {
  windowsHide: true,
  env: { ...process.env, AGENTWORKS_DATA: data, AGENTWORKS_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
for (const stream of [service.stdout, service.stderr])
  stream.on('data', (chunk) => {
    logs += chunk.toString()
  })
try {
  let ready = false
  for (let attempt = 0; attempt < 100 && service.exitCode === null; attempt++) {
    if (logs.includes(base)) {
      ready = true
      break
    }
    await delay(50)
  }
  assert.ok(ready, '本机服务未启动 ' + logs)
  const health = await fetch(base + '/api/health').then((r) => r.json())
  assert.equal(health.name, 'linggou-agentworks')
  const page = await fetch(base).then((r) => r.text())
  assert.match(page, /灵构智能灵工平台/)
  const assets = Array.from(page.matchAll(/(?:href|src)="(\/[^"]+)"/g), (m) => m[1])
  const css = assets.find((v) => v.endsWith('.css'))
  assert.ok(css && assets.some((v) => v.endsWith('.js')))
  const styles = await fetch(base + css).then((r) => r.text())
  for (const m of styles.matchAll(/url\(["']?(\/[^"')]+\.woff2)/g)) assets.push(m[1])
  assets.push('/spark.svg')
  for (const asset of assets) {
    const r = await fetch(base + asset)
    assert.equal(r.status, 200, asset)
    assert.ok((await r.arrayBuffer()).byteLength > 0, asset)
  }
  const snapshot = await fetch(base + '/api/workspace').then((r) => r.json())
  assert.equal(snapshot.revision, 1)
  assert.equal(snapshot.data.workers.length, 35)
  const result = await fetch(base + '/api/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 1, command: { type: 'dashboard', value: 'trend' } }),
  })
  assert.equal(result.status, 200)
  assert.equal((await result.json()).data.dashboard, 'trend')
  console.log('构建验收通过　首页、' + assets.length + ' 份本机资源、SQLite 初始数据和写入均正常。')
} finally {
  if (service.exitCode === null) {
    const exited = once(service, 'exit')
    service.kill('SIGTERM')
    await exited
  }
}

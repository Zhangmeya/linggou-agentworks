import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { makeServer } from './http.mjs'

export function start(trial = false) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const port = Number(process.env.AGENTWORKS_PORT || (trial ? 5190 : 5186))
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('AGENTWORKS_PORT 应为 1 至 65535 之间的可用端口。')
    process.exit(1)
  }
  const folder = resolve(root, process.env.AGENTWORKS_DATA || (trial ? '.trial' : '.data'))
  const base = 'http://127.0.0.1:' + port
  function openPage() {
    if (process.argv.includes('--open') && process.platform === 'win32') {
      const launcher = spawn('explorer.exe', [base], { detached: true, windowsHide: true, stdio: 'ignore' })
      launcher.once('error', () => console.warn('请在浏览器中打开 ' + base))
      launcher.unref()
    }
  }
  const origin = trial ? process.env.AGENTWORKS_ORIGIN || '' : ''
  const server = makeServer({
    folder,
    dist: resolve(root, 'dist'),
    trial,
    origin,
    dev: !trial && process.argv.includes('--dev'),
  })
  server.on('error', async (err) => {
    if (err.code === 'EADDRINUSE') {
      if (!trial)
        try {
          const r = await fetch(base + '/api/health', { signal: AbortSignal.timeout(1500) })
          const health = await r.json()
          if (health.name === 'linggou-agentworks' && health.mode === 'demo') {
            console.log('服务已在运行 ' + base)
            openPage()
            return
          }
        } catch {}
      console.error('端口被占用，请将 AGENTWORKS_PORT 改为其他可用端口再启动。')
    } else console.error(err)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(
      '灵构智能 · AgentWorks ' +
        (trial ? '内测版 ' : '本机演示 ') +
        (origin || base) +
        '\n数据目录 ' +
        folder +
        '\n按 Ctrl+C 停止服务。',
    )
    if (!origin) openPage()
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
  return server
}

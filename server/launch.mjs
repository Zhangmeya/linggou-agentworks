import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { makeServer } from './http.mjs'
import { serverListener } from './listener.mjs'
import { intranetListener } from './intranet.mjs'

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
  const listener = serverListener(trial, origin)
  const lan = intranetListener(origin, listener.httpsServer)
  if (lan && lan.port === port) throw Error('内网端口需与 HTTPS 监听端口不同')
  const server = makeServer({
    folder,
    dist: resolve(root, 'dist'),
    trial,
    origin,
    httpsServer: listener.httpsServer,
    lan,
    dev: !trial && process.argv.includes('--dev'),
  })
  const shutdown = () => {
    if (server.listening) server.close()
    if (lan?.server.listening) lan.server.close()
  }
  const fail = async (err) => {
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
    shutdown()
  }
  server.on('error', fail)
  if (lan) lan.server.on('error', fail)
  server.listen(port, listener.host, () => {
    console.log(
      '灵构智能 · AgentWorks ' +
        (trial ? '内测版 ' : '本机演示 ') +
        (origin || base) +
        '\n数据目录 ' +
        folder +
        '\n按 Ctrl+C 停止服务。',
    )
    if (!origin) openPage()
    if (lan) lan.server.listen(lan.port, listener.host, () => console.log('内网测试入口  ' + lan.origin))
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown)
  return server
}

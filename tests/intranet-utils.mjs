import { createServer as createTLS } from 'node:https'
import { request } from 'node:http'
import { join } from 'node:path'
import { bindBrowser } from '../server/loopback.mjs'
import { makeServer } from '../server/http.mjs'
import { intranetListener } from '../server/intranet.mjs'

// A disposable browser sends its test origin to this loopback-only fixture.
// No DNS, LAN listener, certificate store or system proxy changes are needed.
export const testHost = '10.60.81.29'
export const lanOrigin = 'http://' + testHost
export const secureOrigin = 'https://' + testHost

export async function intranetFixture(root, folder, peer = '192.168.88.31') {
  const httpsServer = createTLS()
  const lan = intranetListener(secureOrigin, httpsServer, {
    AGENTWORKS_LAN_ORIGIN: lanOrigin,
    AGENTWORKS_LAN_PORT: '8080',
  })
  makeServer({ folder, dist: join(root, 'dist'), trial: true, origin: secureOrigin, httpsServer, lan })
  // Give each request an explicit, synthetic client address in this test process only.
  lan.server.prependListener('request', (req) => {
    Object.defineProperty(req.socket, 'remoteAddress', { configurable: true, value: peer })
  })
  const stop = async () => {
    await Promise.all([lan.server, httpsServer].map((s) => new Promise((done) => s.close(done))))
  }
  try {
    await bindBrowser(httpsServer)
    const port = await bindBrowser(lan.server)
    const send = (path, method = 'GET', headers = {}) =>
      new Promise((resolve, reject) => {
        const req = request(
          { host: '127.0.0.1', port, path, method, headers: { Host: testHost, ...headers } },
          (res) => {
            let data = ''
            res.setEncoding('utf8')
            res.on('data', (chunk) => (data += chunk))
            res.on('end', () => resolve({ code: res.statusCode, data: JSON.parse(data) }))
          },
        )
        req.on('error', reject)
        req.end()
      })
    return {
      base: lanOrigin,
      proxy: { server: 'http://127.0.0.1:' + port },
      ready: (await send('/api/ready')).data,
      setPeer: (address) => (peer = address),
      send,
      stop,
    }
  } catch (e) {
    await stop()
    throw e
  }
}

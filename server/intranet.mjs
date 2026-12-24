import { createServer } from 'node:http'
import { isIPv4 } from 'node:net'

export function privateAddress(value = '') {
  const address = value.replace(/^::ffff:/, '')
  return isIPv4(address) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address)
}
// A separate, explicit test-only listener must use the same private address as TLS.
export function intranetListener(secureOrigin, httpsServer, env = process.env) {
  const origin = env.AGENTWORKS_LAN_ORIGIN
  const configuredPort = env.AGENTWORKS_LAN_PORT
  if (!origin && !configuredPort) return null
  const port = Number(configuredPort)
  if (!httpsServer || !origin || !Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('内网测试入口需同时提供 HTTPS 服务、内网访问地址及监听端口')
  const url = new URL(origin)
  if (
    url.protocol !== 'http:' ||
    url.origin !== origin ||
    !privateAddress(url.hostname) ||
    new URL(secureOrigin).hostname !== url.hostname
  )
    throw Error('内网测试入口仅允许与 HTTPS 相同的私有 IPv4 地址')
  return { server: createServer(), origin, port }
}

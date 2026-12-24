import { readFileSync } from 'node:fs'
import { X509Certificate } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { createServer } from 'node:https'
import { validateOrigin } from './http.mjs'

// Clear-text backends always stay on loopback. A separate container may map the
// TLS port to a different host port, so Host and Origin use the public URL.
export function serverListener(trial, origin, env = process.env) {
  const key = env.AGENTWORKS_TLS_KEY
  const cert = env.AGENTWORKS_TLS_CERT
  const host = env.AGENTWORKS_BIND
  if (!key && !cert && !host) return { host: '127.0.0.1' }
  if (!trial || !origin || !key || !cert || !host || !isIPv4(host))
    throw Error('HTTPS 直连需要内测模式、访问地址、监听 IPv4 地址、证书和私钥')
  const name = new URL(validateOrigin(origin)).hostname
  const chain = readFileSync(cert)
  const leaf = new X509Certificate(chain)
  if (!(isIPv4(name) ? leaf.checkIP(name) : leaf.checkHost(name))) throw Error('访问地址与证书不匹配')
  const now = Date.now()
  if (now < Date.parse(leaf.validFrom) || now >= Date.parse(leaf.validTo)) throw Error('服务器证书不在有效期内')
  return { host, httpsServer: createServer({ cert: chain, key: readFileSync(key), minVersion: 'TLSv1.2' }) }
}

const https = require('node:https')
const http = require('node:http')
const tls = require('node:tls')
const fs = require('node:fs')
const site = new URL(process.env.AGENTWORKS_ORIGIN)
const req = https.get(
  {
    host: '127.0.0.1',
    port: Number(process.env.AGENTWORKS_PORT),
    path: '/api/ready',
    headers: { Host: site.host },
    ca: fs.readFileSync(process.env.AGENTWORKS_TLS_CERT),
    checkServerIdentity: (_, cert) => tls.checkServerIdentity(site.hostname, cert),
    timeout: 4000,
  },
  (res) => {
    let data = ''
    res.on('data', (part) => {
      data += part
    })
    res.on('end', () => {
      const result = JSON.parse(data)
      const ready =
        res.statusCode === 200 &&
        result.ok &&
        result.mode === 'trial' &&
        result.name === 'linggou-agentworks' &&
        result.version === process.env.APP_RELEASE
      if (!ready) process.exitCode = 1
      if (!ready) console.error('Service is not ready')
    })
  },
)
req.on('timeout', () => req.destroy(new Error('timeout')))
req.on('error', (error) => {
  console.error(error.code || error.message)
  process.exitCode = 1
})
if (process.env.AGENTWORKS_LAN_ORIGIN) {
  const lan = http.get(
    {
      host: '127.0.0.1',
      port: Number(process.env.AGENTWORKS_LAN_PORT),
      path: '/api/ready',
      headers: { Host: new URL(process.env.AGENTWORKS_LAN_ORIGIN).host },
      timeout: 4000,
    },
    (res) => {
      let data = ''
      res.on('data', (part) => {
        data += part
      })
      res.on('end', () => {
        const result = JSON.parse(data)
        if (
          res.statusCode !== 200 ||
          !result.ok ||
          result.mode !== 'trial' ||
          result.version !== process.env.APP_RELEASE
        )
          process.exitCode = 1
      })
    },
  )
  lan.on('timeout', () => lan.destroy(new Error('timeout')))
  lan.on('error', (error) => {
    console.error(error.code || error.message)
    process.exitCode = 1
  })
}

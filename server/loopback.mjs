import { randomInt } from 'node:crypto'
import { once } from 'node:events'

// Windows may assign a system-selected port such as 6667, which browsers and fetch block.
const reserved = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080,
])
export async function bindBrowser(server, preferred) {
  for (let i = 0; i < 20; i++) {
    const port = i === 0 && preferred && !reserved.has(preferred) ? preferred : randomInt(12000, 48000)
    try {
      server.listen({ host: '127.0.0.1', port, exclusive: true })
      await once(server, 'listening')
      return server.address().port
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error
    }
  }
  throw Error('没有可用的本机浏览器端口，请稍后重试。')
}

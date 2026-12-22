import { createServer } from 'vite'
process.argv.push('--dev')
await import('./start.mjs')
const vite = await createServer()
await vite.listen()
vite.printUrls()

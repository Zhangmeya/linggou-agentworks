import { build } from 'esbuild'
import { statSync } from 'node:fs'

const output = 'runtime/start.mjs'
await build({
  entryPoints: ['server/start.mjs'],
  outfile: output,
  bundle: true,
  format: 'esm',
  target: 'node24',
  platform: 'node',
  charset: 'utf8',
  legalComments: 'eof',
})
console.log('本机服务已构建　' + output + ' · ' + Math.ceil(statSync(output).size / 1024) + ' KB')

import { build } from 'esbuild'
import { statSync } from 'node:fs'

for (const entry of ['start', 'trial', 'manage']) {
  const output = (process.env.AW_CANDIDATE ? 'test-results/candidate/' : '') + 'runtime/' + entry + '.mjs'
  await build({
    entryPoints: ['server/' + entry + '.mjs'],
    outfile: output,
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'node24',
    platform: 'node',
    charset: 'utf8',
    legalComments: 'eof',
  })
  console.log('本机服务已构建　' + output + ' · ' + Math.ceil(statSync(output).size / 1024) + ' KB')
}

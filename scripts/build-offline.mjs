import { build as frontend } from 'vite'
import { build as bundle } from 'esbuild'
import { resolve, join } from 'node:path'
import { assets, releaseVersion } from './release-utils.mjs'

const dest = resolve('test-results/offline-build')
await frontend({ build: { outDir: join(dest, 'dist'), emptyOutDir: true } })
assets(dest)
await bundle({
  entryPoints: ['server/offline.mjs'],
  outfile: join(dest, 'runtime/offline.mjs'),
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  charset: 'utf8',
  legalComments: 'eof',
})
console.log('离线服务和本机界面已构建', releaseVersion)

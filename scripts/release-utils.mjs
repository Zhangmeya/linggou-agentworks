import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { version } from '../domain/constants.ts'

export const nodeVersion = 'v24.24.0'
// Pinned from the Node.js release distribution (SHASUMS256.txt).
export const targets = {
  x64: {
    machine: 62,
    platform: 'x86_64',
    sha256: 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17',
  },
  arm64: {
    machine: 183,
    platform: 'aarch64',
    sha256: '1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31',
  },
}
export const releaseVersion = 'v' + version
export const buildRoot = resolve(process.env.AW_CANDIDATE ? 'test-results/candidate' : '.')
export const releaseDir = join(buildRoot, 'releases')
export const reviewDir = join(releaseDir, '灵构智能灵工平台-' + releaseVersion + '-内测验收')
export const stem = '灵构智能灵工平台-内测版-' + releaseVersion + '-Linux'
export const archive = (arch) => join(releaseDir, stem + '-' + arch + '.tar.gz')
export const checksums = join(releaseDir, stem + '-SHA256SUMS.txt')
export const checksum = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
export const nodeArchive = (arch) => 'node-' + nodeVersion + '-linux-' + arch
export const baseFiles = [
  'agentworks.sh',
  'agentworks.service',
  'agentworks.env.example',
  'nginx.conf.example',
  'README.md',
  'bin/node',
  'licenses/NODE.txt',
  'licenses/DEPENDENCIES.txt',
  'release.json',
  'runtime/trial.mjs',
  'runtime/manage.mjs',
  'dist/index.html',
  'dist/brand.svg',
  'dist/spark.svg',
]
export const assetName =
  /^(?:index-[\w-]+\.(?:js|css)|(?:barlow-latin-(?:5|6)00|manrope-latin-wght)-normal-[\w-]+\.woff2)$/
export const mode = (path) => (['agentworks.sh', 'bin/node'].includes(path) ? 0o755 : 0o644)
export function assets(root) {
  const filenames = readdirSync(join(root, 'dist/assets')).sort()
  assert.ok(
    filenames.every((f) => assetName.test(f)),
    '存在未识别的前端资源',
  )
  for (const [type, count] of [
    ['.js', 1],
    ['.css', 1],
    ['.woff2', 3],
  ])
    assert.equal(filenames.filter((f) => f.endsWith(type)).length, count, type)
  return filenames.map((f) => 'dist/assets/' + f)
}
export function machine(file, arch) {
  const h = readFileSync(file)
  assert.equal(h.subarray(0, 6).toString('hex'), '7f454c460201')
  assert.equal(h.readUInt16LE(18), targets[arch].machine)
}
export const manifest = (dir, files) =>
  [...files]
    .sort()
    .map((f) => checksum(join(dir, f)) + '  ' + f + '\n')
    .join('')

import assert from 'node:assert/strict'
import { readFileSync, realpathSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename, dirname } from 'node:path'
import { t as list, x as extract } from 'tar'
import {
  nodeVersion,
  targets,
  releaseVersion,
  releaseDir,
  archive,
  checksums,
  checksum,
  baseFiles,
  assets,
  machine,
  mode,
  manifest,
  buildRoot,
} from './release-utils.mjs'
import { exerciseInstall } from '../tests/installation.mjs'

const text = (path) => readFileSync(path, 'utf8')
assert.equal(
  text(checksums),
  manifest(
    releaseDir,
    Object.keys(targets).map((a) => basename(archive(a))),
  ),
)
const scratch = realpathSync(tmpdir())
for (const arch of Object.keys(targets)) {
  const file = archive(arch)
  const files = [...baseFiles, ...assets(buildRoot)]
  const paths = [...files, 'SHA256SUMS'].sort()
  const actual = []
  await list({
    file,
    strict: true,
    onReadEntry: (entry) => {
      const name = entry.path.slice('agentworks/'.length)
      actual.push({ path: entry.path, type: entry.type, mode: entry.mode, expected: mode(name) })
    },
  })
  assert.deepEqual(
    actual.map((e) => e.path).sort(),
    paths.map((path) => 'agentworks/' + path),
  )
  for (const e of actual) {
    assert.equal(e.type, 'File')
    assert.equal(e.mode, e.expected, e.path)
  }
  const temp = mkdtempSync(join(scratch, 'aw-trial-'))
  const root = join(temp, 'agentworks')
  try {
    await extract({ file, cwd: temp, strict: true })
    const index = JSON.parse(text(join(root, 'release.json')))
    assert.equal(index.arch, arch)
    assert.equal(index.node, nodeVersion)
    assert.equal(index.mode, 'trial')
    assert.equal('v' + index.version, releaseVersion)
    assert.equal(index.sha256, targets[arch].sha256)
    assert.equal(text(join(root, 'SHA256SUMS')), manifest(root, files))
    for (const f of files.filter((f) => f.startsWith('dist/') || f.startsWith('runtime/'))) {
      assert.equal(checksum(join(root, f)), checksum(join(buildRoot, f)), f)
    }
    machine(join(root, 'bin/node'), arch)
    const script = text(join(root, 'agentworks.sh'))
    assert.ok(!script.includes('\r') && !script.includes('@@') && !text(join(root, 'README.md')).includes('@@'))
    console.log(basename(file), paths.length + ' 项，逐项摘要、ELF、文件名和权限通过', checksum(file))
    await exerciseInstall(root, temp, index.version)
  } finally {
    // Only remove the direct child just created for this isolated extraction.
    const location = realpathSync(temp)
    assert.ok(dirname(location) === scratch && /^aw-trial-[a-z0-9]+$/i.test(basename(location)))
    rmSync(location, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
  }
}
console.log('解压验收通过，宿主', process.platform, process.arch, process.version)

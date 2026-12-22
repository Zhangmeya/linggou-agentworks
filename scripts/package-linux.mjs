import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  realpathSync,
  rmSync,
  renameSync,
} from 'node:fs'
import { basename, join, dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { c as pack } from 'tar'
import {
  nodeVersion,
  targets,
  releaseVersion,
  buildRoot,
  releaseDir,
  archive,
  checksums,
  checksum,
  nodeArchive,
  baseFiles,
  assets,
  machine,
  mode,
  manifest,
} from './release-utils.mjs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal('v' + pkg.version, releaseVersion)
const cache = resolve('test-results/node-runtime')
mkdirSync(cache, { recursive: true })
mkdirSync(releaseDir, { recursive: true })
const text = (path) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
const notices = [...Object.keys(pkg.dependencies), 'scheduler']
  .sort()
  .map((name) => {
    const dir = join('node_modules', name)
    const dep = JSON.parse(text(join(dir, 'package.json')))
    return name + ' ' + dep.version + '\n\n' + text(join(dir, 'LICENSE')).trim() + '\n'
  })
  .join('\n===========================\n\n')

for (const [arch, info] of Object.entries(targets)) {
  const source = nodeArchive(arch)
  const raw = join(cache, source + '.tar.xz')
  const url = 'https://nodejs.org/dist/' + nodeVersion + '/' + basename(raw)
  if (!existsSync(raw)) {
    const partial = raw + '.part'
    execFileSync('curl', ['-fSsL', '--retry', '2', '--max-time', '420', '--output', partial, url], {
      stdio: 'inherit',
      windowsHide: true,
    })
    assert.equal(checksum(partial), info.sha256, 'Node.js 下载校验失败 ' + url)
    renameSync(partial, raw)
  }
  assert.equal(checksum(raw), info.sha256, 'Node.js 包校验失败，请重新下载 ' + url + ' 到 ' + raw)
  const scratch = realpathSync(resolve('test-results'))
  const temp = mkdtempSync(join(scratch, 'linux-' + arch + '-'))
  try {
    execFileSync('tar', ['-xJf', raw, '-C', temp, source + '/bin/node', source + '/LICENSE'], {
      windowsHide: true,
    })
    const stage = join(temp, 'agentworks')
    const files = [...baseFiles, ...assets(buildRoot)]
    for (const path of files) {
      const dest = join(stage, path)
      mkdirSync(dirname(dest), { recursive: true })
      if (path === 'bin/node' || path === 'licenses/NODE.txt')
        copyFileSync(join(temp, source, path === 'bin/node' ? path : 'LICENSE'), dest)
      else if (path === 'licenses/DEPENDENCIES.txt') writeFileSync(dest, notices)
      else if (path.startsWith('dist/') || path.startsWith('runtime/')) copyFileSync(join(buildRoot, path), dest)
      else if (path === 'release.json')
        writeFileSync(
          dest,
          JSON.stringify(
            {
              name: pkg.name,
              mode: 'trial',
              version: pkg.version,
              os: 'linux',
              arch,
              machine: info.platform,
              node: nodeVersion,
              distribution: url,
              sha256: info.sha256,
            },
            null,
            2,
          ) + '\n',
        )
      else
        writeFileSync(
          dest,
          text(join('deploy', path))
            .replaceAll('@@ARCH@@', arch)
            .replaceAll('@@MACHINE@@', info.platform)
            .replaceAll('@@NODE@@', nodeVersion)
            .replaceAll('@@VERSION@@', releaseVersion),
        )
    }
    machine(join(stage, 'bin/node'), arch)
    writeFileSync(join(stage, 'SHA256SUMS'), manifest(stage, files))
    // Supply file paths individually. Neither the source tree nor the staging directory is packed recursively.
    await pack(
      {
        cwd: stage,
        file: archive(arch),
        gzip: true,
        noMtime: true,
        portable: true,
        strict: true,
        prefix: 'agentworks',
        onWriteEntry(e) {
          e.mode = mode(e.path.replace(/^agentworks\//, ''))
        },
      },
      [...files, 'SHA256SUMS'].sort(),
    )
    console.log(basename(archive(arch)), files.length + 1, '项，已核对 ELF ' + info.platform)
  } finally {
    const location = realpathSync(temp)
    assert.ok(dirname(location) === scratch && /^linux-(?:x64|arm64)-[a-z0-9]+$/i.test(basename(location)))
    rmSync(location, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
  }
}
writeFileSync(
  checksums,
  manifest(
    releaseDir,
    Object.keys(targets).map((arch) => basename(archive(arch))),
  ),
)
console.log('外部校验清单', checksums)

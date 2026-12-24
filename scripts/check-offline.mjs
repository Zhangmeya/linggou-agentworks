import assert from 'node:assert/strict'
import { readFileSync, readdirSync, lstatSync, realpathSync, mkdtempSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { x as extract, t as list } from 'tar'
import {
  releaseDir,
  releaseVersion,
  nodeVersion,
  assets,
  manifest,
  checksum,
  machine,
  mode,
} from './release-utils.mjs'

const compiled = resolve('test-results/offline-build')
const title = '灵构智能灵工平台-离线版-' + releaseVersion
const text = (file) => readFileSync(file, 'utf8')
const files = ['Windows-x64.zip', 'Linux-x64.tar.gz', 'Linux-arm64.tar.gz'].map((s) => title + '-' + s)
assert.equal(text(join(releaseDir, title + '-SHA256SUMS.txt')), manifest(releaseDir, files))
const common = ['dist/index.html', 'dist/brand.svg', 'dist/spark.svg', 'runtime/offline.mjs', ...assets(compiled)]
const scratch = realpathSync(tmpdir())
for (const name of files) {
  const win = name.endsWith('.zip')
  const os = win ? 'win32' : 'linux'
  const arch = name.includes('arm64') ? 'arm64' : 'x64'
  const file = join(releaseDir, name)
  const directory = mkdtempSync(join(scratch, 'aw 离线-'))
  const root = join(directory, win ? 'AgentWorks' : 'agentworks')
  const bin = win ? 'bin/node.exe' : 'bin/node'
  const allowed = [
    bin,
    '使用说明.txt',
    'licenses/NODE.txt',
    'licenses/DEPENDENCIES.txt',
    'release.json',
    ...common,
    ...(win ? ['启动灵构智能.cmd', '体验样例.cmd', '数据管理.cmd', '停止服务.cmd'] : ['agentworks.sh']),
  ]
  const expected = [...allowed, 'SHA256SUMS'].sort()
  try {
    if (win) {
      if (process.platform === 'win32') {
        const command = `$ErrorActionPreference='Stop'
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive=[IO.Compression.ZipFile]::OpenRead($env:AW_ZIP_PATH)
        try{
          $actual=@($archive.Entries | ForEach-Object {$_.FullName})
          $expected=($env:AW_ZIP_FILES|ConvertFrom-Json)
          if($actual.Count -ne $expected.Count -or (Compare-Object $actual $expected -CaseSensitive)){throw 'Unexpected zip entries'}
        }finally{$archive.Dispose()}
        [IO.Compression.ZipFile]::ExtractToDirectory($env:AW_ZIP_PATH,$env:AW_ZIP_DEST)`
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
          windowsHide: true,
          env: {
            ...process.env,
            AW_ZIP_PATH: file,
            AW_ZIP_DEST: directory,
            AW_ZIP_FILES: JSON.stringify(expected.map((n) => 'AgentWorks/' + n)),
          },
        })
      } else execFileSync('unzip', ['-q', file, '-d', directory])
    } else {
      const items = []
      await list({
        file,
        strict: true,
        onReadEntry(entry) {
          const short = entry.path.replace(/^agentworks\//, '')
          assert.equal(entry.type, 'File')
          assert.equal(entry.mode, mode(short))
          items.push(entry.path)
        },
      })
      assert.deepEqual(
        items.sort(),
        expected.map((p) => 'agentworks/' + p),
      )
      await extract({ file, strict: true, cwd: directory })
    }
    assert.deepEqual(readdirSync(directory), [basename(root)])
    const actual = readdirSync(root, { recursive: true })
      .filter((n) => !lstatSync(join(root, n)).isDirectory())
      .map((n) => n.replaceAll('\\', '/'))
      .sort()
    assert.deepEqual(actual, expected)
    for (const path of expected) assert.ok(lstatSync(join(root, path)).isFile(), path)
    const info = JSON.parse(text(join(root, 'release.json')))
    assert.equal(info.mode, 'offline')
    assert.equal(info.os, win ? 'windows' : 'linux')
    assert.equal(info.arch, arch)
    assert.equal(info.node, nodeVersion)
    assert.equal('v' + info.version, releaseVersion)
    assert.equal(text(join(root, 'SHA256SUMS')), manifest(root, allowed))
    assert.doesNotMatch(text(join(root, '使用说明.txt')), /@@[A-Z]+@@/)
    for (const path of common) assert.equal(checksum(join(root, path)), checksum(join(compiled, path)))
    if (win)
      assert.equal(checksum(join(root, bin)), '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e')
    else machine(join(root, bin), arch)
    console.log(name, expected.length + ' 项，架构、摘要和文件范围通过')
    if (os === process.platform && arch === process.arch) {
      const binary = join(root, bin)
      const env = {
        ...process.env,
        AW_OFFLINE_PACKAGE: root,
        AW_OFFLINE_NO_OPEN: '1',
        NODE_PATH: '',
        NODE_OPTIONS: '',
      }
      env.PATH = win ? join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin'
      assert.equal(execFileSync(binary, ['-v'], { env, windowsHide: true }).toString().trim(), nodeVersion)
      execFileSync(binary, [resolve('tests/offline-install.mjs')], {
        cwd: directory,
        env,
        windowsHide: true,
        stdio: 'inherit',
        timeout: 180000,
      })
      assert.equal(text(join(root, 'SHA256SUMS')), manifest(root, allowed))
    }
  } finally {
    const owned = realpathSync(directory)
    assert.ok(dirname(owned) === scratch && /^aw 离线-[a-z0-9]+$/i.test(basename(owned)))
    rmSync(owned, { recursive: true, force: true, maxRetries: 5, retryDelay: 350 })
  }
}

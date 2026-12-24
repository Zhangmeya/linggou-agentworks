import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  realpathSync,
  renameSync,
  rmSync,
  lstatSync,
  readdirSync,
} from 'node:fs'
import { basename, join, dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { c as pack } from 'tar'
import {
  nodeVersion,
  targets,
  releaseVersion,
  releaseDir,
  checksum,
  nodeArchive,
  assets,
  machine,
  manifest,
  mode,
} from './release-utils.mjs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal('v' + pkg.version, releaseVersion)
const title = '灵构智能灵工平台-离线版-' + releaseVersion
const compiled = resolve('test-results/offline-build')
const cache = resolve('test-results/node-runtime')
mkdirSync(cache, { recursive: true })
mkdirSync(releaseDir, { recursive: true })
const scratch = realpathSync(resolve('test-results'))
const text = (path) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
const notices = [...Object.keys(pkg.dependencies), 'scheduler']
  .sort()
  .map((name) => {
    const dir = join('node_modules', name)
    const dep = JSON.parse(text(join(dir, 'package.json')))
    return name + ' ' + dep.version + '\n\n' + text(join(dir, 'LICENSE')).trim() + '\n'
  })
  .join('\n===========================\n\n')
const binHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
const archives = []
const bat = (action) =>
  [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'chcp 65001 >nul',
    'cd /d "%~dp0"',
    '"%~dp0bin\\node.exe" --disable-warning=ExperimentalWarning "%~dp0runtime\\offline.mjs" ' + action,
    'set "rc=%errorlevel%"',
    'if not "%AW_OFFLINE_NO_OPEN%"=="1" ' + (action === 'manage' ? 'pause' : 'if not "%rc%"=="0" pause'),
    'exit /b %rc%',
    '',
  ].join('\r\n')
const commands = {
  '启动灵构智能.cmd': 'start',
  '体验样例.cmd': 'sample',
  '数据管理.cmd': 'manage',
  '停止服务.cmd': 'stop',
}
const sh =
  '#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\nexec ./bin/node --disable-warning=ExperimentalWarning ./runtime/offline.mjs "$@"\n'
const output = (name, contents) => {
  mkdirSync(dirname(name), { recursive: true })
  writeFileSync(name, contents)
}
const copy = (source, destination) => {
  assert.ok(lstatSync(source).isFile())
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
}
function cached(name, path, expected) {
  const filename = join(cache, name)
  const url = 'https://nodejs.org/dist/' + nodeVersion + '/' + path
  if (!existsSync(filename)) {
    const part = filename + '.part'
    execFileSync('curl', ['-fSsL', '--retry', '2', '--max-time', '420', '--output', part, url], {
      stdio: 'inherit',
      windowsHide: true,
    })
    assert.equal(checksum(part), expected, '运行环境校验失败 ' + url)
    renameSync(part, filename)
  }
  assert.equal(checksum(filename), expected, '缓存校验失败 ' + filename)
  return { url, filename }
}
function zip(stage, destination) {
  if (process.platform === 'win32') {
    const ps = `$ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $root=$env:AW_ZIP_ROOT
    $archive=[IO.Compression.ZipFile]::Open($env:AW_ZIP_PATH,[IO.Compression.ZipArchiveMode]::Create,[Text.Encoding]::UTF8)
    try{
      foreach($path in [IO.Directory]::GetFiles($root,'*',[IO.SearchOption]::AllDirectories)){
        $name='AgentWorks/'+$path.Substring($root.Length+1).Replace([char]92,[char]47)
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$path,$name,[IO.Compression.CompressionLevel]::Optimal)
      }
    }finally{$archive.Dispose()}`
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      windowsHide: true,
      env: { ...process.env, AW_ZIP_ROOT: stage, AW_ZIP_PATH: destination },
    })
  } else execFileSync('zip', ['-X', '-r', '-q', destination, basename(stage)], { cwd: dirname(stage) })
}
const temp = mkdtempSync(join(scratch, 'offline-pkg-'))
try {
  for (const [arch, info] of Object.entries(targets)) {
    const source = nodeArchive(arch)
    const path = source + '.tar.xz'
    const { url, filename } = cached(path, path, info.sha256)
    execFileSync('tar', ['-xJf', filename, '-C', temp, source + '/bin/node', source + '/LICENSE'], {
      windowsHide: true,
    })
    machine(join(temp, source, 'bin/node'), arch)
    await create(
      'Linux',
      arch,
      info.platform,
      url,
      info.sha256,
      join(temp, source, 'bin/node'),
      join(temp, source, 'LICENSE'),
    )
  }
  const win = cached('node-' + nodeVersion + '-win-x64.exe', 'win-x64/node.exe', binHash)
  const pe = readFileSync(win.filename)
  assert.equal(pe.subarray(0, 2).toString(), 'MZ')
  const offset = pe.readUInt32LE(60)
  assert.equal(pe.readUInt32LE(offset), 0x4550)
  assert.equal(pe.readUInt16LE(offset + 4), 0x8664)
  await create(
    'Windows',
    'x64',
    'AMD64',
    win.url,
    binHash,
    win.filename,
    join(temp, nodeArchive('x64'), 'LICENSE'),
  )
  writeFileSync(join(releaseDir, title + '-SHA256SUMS.txt'), manifest(releaseDir, archives))
} finally {
  const owned = realpathSync(temp)
  assert.ok(dirname(owned) === scratch && /^offline-pkg-[a-z0-9]+$/i.test(basename(owned)))
  rmSync(owned, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
async function create(os, arch, machineId, url, sha256, nodePath, license) {
  const win = os === 'Windows'
  const filename = title + '-' + os + '-' + arch + (win ? '.zip' : '.tar.gz')
  const stage = join(temp, os + '-' + arch, win ? 'AgentWorks' : 'agentworks')
  const partial = join(temp, filename)
  const copied = [
    'dist/index.html',
    'dist/brand.svg',
    'dist/spark.svg',
    ...assets(compiled),
    'runtime/offline.mjs',
  ]
  const bin = win ? 'bin/node.exe' : 'bin/node'
  const scripts = win ? Object.keys(commands) : ['agentworks.sh']
  const files = [
    ...copied,
    ...scripts,
    'licenses/NODE.txt',
    'licenses/DEPENDENCIES.txt',
    'release.json',
    bin,
    '使用说明.txt',
  ]
  for (const file of copied) copy(join(compiled, file), join(stage, file))
  copy(nodePath, join(stage, bin))
  copy(license, join(stage, 'licenses/NODE.txt'))
  output(join(stage, 'licenses/DEPENDENCIES.txt'), notices)
  output(
    join(stage, 'release.json'),
    JSON.stringify(
      {
        name: pkg.name,
        version: pkg.version,
        mode: 'offline',
        os: os.toLowerCase(),
        arch,
        machine: machineId,
        node: nodeVersion,
        distribution: url,
        sha256,
      },
      null,
      2,
    ) + '\n',
  )
  for (const script of scripts) output(join(stage, script), win ? bat(commands[script]) : sh)
  const guide = (text('deploy/offline-' + os.toLowerCase() + '.txt') + '\n' + text('deploy/offline-common.txt'))
    .replaceAll('@@VERSION@@', releaseVersion)
    .replaceAll('@@ARCH@@', arch)
    .replaceAll('@@MACHINE@@', machineId)
    .replaceAll('@@NODE@@', nodeVersion)
    .replaceAll('@@FILE@@', filename)
  output(join(stage, '使用说明.txt'), win ? '\ufeff' + guide.replaceAll('\n', '\r\n') : guide)
  output(join(stage, 'SHA256SUMS'), manifest(stage, files))
  const expected = [...files, 'SHA256SUMS'].sort()
  const paths = readdirSync(stage, { recursive: true })
    .filter((path) => !lstatSync(join(stage, path)).isDirectory())
    .map((path) => path.replaceAll('\\', '/'))
    .sort()
  assert.deepEqual(paths, expected)
  if (win) zip(stage, partial)
  else
    await pack(
      {
        cwd: stage,
        file: partial,
        gzip: true,
        noMtime: true,
        portable: true,
        strict: true,
        prefix: 'agentworks',
        onWriteEntry(entry) {
          entry.mode = mode(entry.path.replace(/^agentworks\//, ''))
        },
      },
      expected,
    )
  const out = join(releaseDir, filename)
  renameSync(partial, out)
  archives.push(filename)
  console.log(filename, expected.length + ' 项', checksum(out))
}

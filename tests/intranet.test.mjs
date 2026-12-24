import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { initTrial } from '../server/auth.mjs'
import { intranetListener, privateAddress } from '../server/intranet.mjs'
import { serverListener } from '../server/listener.mjs'
import { directory, user } from './trial-utils.mjs'
import { intranetFixture, lanOrigin, secureOrigin } from './intranet-utils.mjs'

test('内网测试只接受私有 IPv4 地址及其 IPv4 映射形式', () => {
  for (const peer of [
    '10.0.0.1',
    '10.255.255.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.45.1',
    '::ffff:10.0.0.5',
  ]) {
    assert.equal(privateAddress(peer), true, peer)
  }
  for (const peer of [
    undefined,
    '',
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '169.254.0.5',
    '100.64.7.8',
    '172.15.255.254',
    '172.32.0.1',
    '10.9.4.256',
    '192.168.0.1:80',
    '2001:db8::2',
    '::ffff:198.51.100.1',
  ]) {
    assert.equal(privateAddress(peer), false, peer)
  }
})

test('内网 HTTP 默认关闭，要求 HTTPS 服务、相同私有 IP 和有效端口', () => {
  const env = { AGENTWORKS_LAN_ORIGIN: lanOrigin, AGENTWORKS_LAN_PORT: '8080' }
  assert.deepEqual(serverListener(true, '', {}), { host: '127.0.0.1' })
  assert.throws(() => serverListener(true, secureOrigin, { AGENTWORKS_BIND: '0.0.0.0' }), /HTTPS/)
  assert.equal(intranetListener(secureOrigin, null, {}), null)
  assert.throws(() => intranetListener(secureOrigin, null, env), /HTTPS/)
  for (const value of ['', '0', '1.5', '-1', '65536', 'abc']) {
    assert.throws(() => intranetListener(secureOrigin, {}, { ...env, AGENTWORKS_LAN_PORT: value }), /监听端口/)
  }
  for (const url of [
    'https://10.60.81.29',
    lanOrigin + '/',
    lanOrigin + '/index.html',
    lanOrigin + '?x',
    'http://10.60.81.30',
    'http://admin@10.60.81.29',
    'http://127.0.0.1',
    'http://intranet.example',
    'http://203.0.113.3',
  ]) {
    assert.throws(() => intranetListener(secureOrigin, {}, { ...env, AGENTWORKS_LAN_ORIGIN: url }), /私有 IPv4/)
  }
  assert.throws(
    () => intranetListener('https://203.0.113.3', {}, { ...env, AGENTWORKS_LAN_ORIGIN: 'http://203.0.113.3' }),
    /私有 IPv4/,
  )
  const listener = intranetListener(secureOrigin, {}, env)
  assert.equal(listener.origin, lanOrigin)
  assert.equal(listener.port, 8080)
  assert.equal(listener.server.listening, false)
})

test('内网入口限制客户端、Host 和提交来源，本机探针只读服务状态', async (ctx) => {
  const folder = directory('lan-')
  await initTrial(folder, { ...user('admin'), name: '内网管理员', company: '内网验证' })
  mkdirSync(join(folder, 'dist'))
  writeFileSync(join(folder, 'dist', 'index.html'), '<title>Test</title>')
  const { send, setPeer, stop, ready } = await intranetFixture(folder, folder)
  ctx.after(stop)
  assert.equal(ready.ok, true)
  assert.equal(ready.mode, 'trial')
  const anonymous = await send('/api/session')
  assert.equal(anonymous.code, 200)
  assert.equal(anonymous.data.intranet, true)
  assert.equal(anonymous.data.viewer, undefined)
  assert.equal((await send('/api/workspace')).code, 401)
  assert.equal((await send('/api/ready', 'GET', { Host: 'localhost' })).code, 403)
  assert.equal((await send('/api/session', 'GET', { Origin: secureOrigin })).code, 403)
  assert.equal((await send('/api/command', 'POST')).code, 403)
  assert.equal((await send('/api/login', 'POST', { Origin: 'https://example.org' })).code, 403)
  setPeer('127.0.0.1')
  assert.equal((await send('/api/ready')).code, 200)
  assert.equal((await send('/api/health')).code, 200)
  assert.equal((await send('/api/session')).code, 403)
  assert.equal((await send('/api/ready', 'POST', { Origin: lanOrigin })).code, 403)
  setPeer('198.51.100.42')
  assert.equal((await send('/api/ready')).code, 403)
  assert.equal((await send('/api/session', 'GET', { 'X-Forwarded-For': '10.0.0.2' })).code, 403)
  setPeer('::ffff:172.16.0.18')
  assert.equal((await send('/api/session')).code, 200)
})

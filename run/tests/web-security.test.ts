/**
 * The web-facing guards: who may call the API, which values may reach an ssh or fetch command, and which outbound
 * addresses are refused. Each case is an attack the dashboard server must turn away.
 *
 * Run: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertSafeOutboundUrl, hostAllowed, isLoopback, isSafeHost, isSafeKeyPath, isSafeTargetId, isSafeUser,
  originAllowed, refusal, tokenEquals,
} from '../../server/util/security.ts';

test('other websites are refused, the dashboard and command-line tools are not', () => {
  assert.equal(originAllowed('https://evil.example'), false);
  assert.equal(originAllowed('http://localhost.evil.example'), false);
  assert.equal(originAllowed('http://localhost:5173'), true);
  assert.equal(originAllowed('http://127.0.0.1:5174'), true);   // Vite picks another port when 5173 is busy
  assert.equal(originAllowed(undefined), true);                  // curl, the collector: no Origin header
});

test('only this machine may call the API, and only under its own name', () => {
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('::ffff:127.0.0.1'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('192.168.1.20'), false);
  assert.equal(isLoopback('203.0.113.9'), false);
  assert.ok(refusal('203.0.113.9', undefined, 'localhost:3001'));                       // a remote client
  assert.ok(refusal('127.0.0.1', 'https://evil.example', 'localhost:3001'));            // a foreign web page
  assert.ok(refusal('127.0.0.1', undefined, 'attacker.example:3001'));                  // DNS rebinding
  assert.equal(hostAllowed('localhost:3001'), true);
  assert.equal(refusal('127.0.0.1', 'http://localhost:5173', 'localhost:3001'), null);
});

test('target identifiers cannot be object-prototype keys or paths', () => {
  for (const bad of ['__proto__', 'constructor', 'prototype', '../etc', 'a b', 'a;b', '', 'x'.repeat(65), '-rf', undefined, 5, {}]) {
    assert.equal(isSafeTargetId(bad), false, String(bad));
  }
  for (const ok of ['shopflow', 'bench-2', 'death-star', 'sock_shop', 'open.telemetry']) assert.equal(isSafeTargetId(ok), true, ok);
});

test('host, user and key values can never be read as ssh options', () => {
  for (const bad of ['-oProxyCommand=touch /tmp/x', '-F/dev/null', '1.2.3.4;id', '$(id)', 'a b', 'host\n', '', '`id`']) {
    assert.equal(isSafeHost(bad), false, bad);
  }
  for (const ok of ['3.111.58.16', 'ec2-3-111-58-16.ap-south-1.compute.amazonaws.com', 'localhost', '::1']) assert.equal(isSafeHost(ok), true, ok);
  for (const bad of ['root;id', '-oFoo', 'a b', '', '$(id)', 'x'.repeat(40)]) assert.equal(isSafeUser(bad), false, bad);
  for (const ok of ['ubuntu', 'ec2-user', 'admin_1']) assert.equal(isSafeUser(ok), true, ok);
  for (const bad of ['-oProxyCommand=x', 'key\0.pem', 'a\nb', '']) assert.equal(isSafeKeyPath(bad), false, JSON.stringify(bad));
  assert.equal(isSafeKeyPath('~/Downloads/sock-shop-key.pem'), true);
});

test('server-side requests refuse the cloud metadata service, odd schemes and embedded credentials', async () => {
  for (const bad of [
    'http://169.254.169.254/latest/meta-data/', 'http://metadata.google.internal/computeMetadata/v1/', 'http://[fe80::1]/',
    'file:///etc/passwd', 'gopher://127.0.0.1:6379/_PING', 'ftp://example.com/', 'http://user:pw@example.com/', 'not a url', '',
  ]) {
    await assert.rejects(() => assertSafeOutboundUrl(bad), undefined, bad);
  }
  // the benches and the lab hosts are private or loopback addresses and must keep working
  for (const ok of ['http://127.0.0.1:8080/', 'http://localhost:3000', 'http://10.0.0.5:8080/health', 'https://13.201.78.55:8443/']) {
    assert.equal((await assertSafeOutboundUrl(ok)).protocol.startsWith('http'), true, ok);
  }
});

test('token comparison', () => {
  assert.equal(tokenEquals('abc', 'abc'), true);
  assert.equal(tokenEquals('abd', 'abc'), false);
  assert.equal(tokenEquals('', 'abc'), false);
  assert.equal(tokenEquals(undefined, 'abc'), false);
});

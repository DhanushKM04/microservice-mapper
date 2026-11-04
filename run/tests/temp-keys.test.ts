import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { looksLikePrivateKey, saveTempKey, removeTempKey, listTempKeys, wipeTempKeys } from '../../server/util/tempKeys.js';
const KEY = '-----BEGIN OPENSSH PRIVATE KEY-----\r\n' + 'A'.repeat(120) + '\r\n-----END OPENSSH PRIVATE KEY-----\r\n';
test('temp keys', () => {
  assert.ok(looksLikePrivateKey(KEY)); assert.ok(!looksLikePrivateKey('ssh-ed25519 AAAA public')); assert.ok(!looksLikePrivateKey('x'.repeat(200)));
  const k = saveTempKey(KEY, 'a.pem');
  assert.equal((fs.statSync(k.path).mode & 0o777), 0o600);
  assert.ok(!fs.readFileSync(k.path, 'utf8').includes('\r'));
  assert.equal(listTempKeys().length, 1);
  assert.ok(removeTempKey(k.id)); assert.ok(!fs.existsSync(k.path));
  const k2 = saveTempKey(KEY, 'b.pem'); wipeTempKeys(); assert.ok(!fs.existsSync(k2.path));
});

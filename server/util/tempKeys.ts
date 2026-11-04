/**
 * Temporary ssh keys uploaded from the browser, for people who only have the .pem on their laptop.
 * The key is written to a private folder (mode 0700, file 0600), is never logged or sent back, and is deleted when its time
 * runs out (MAPPER_KEY_TTL_HOURS, default 12), when the person removes it, or when the server restarts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = path.join(os.tmpdir(), 'mapper-keys');
const ttlMs = () => Math.max(0.05, Number(process.env.MAPPER_KEY_TTL_HOURS ?? 12)) * 3600_000;
const live = new Map<string, { file: string; name: string; expires: number; timer: NodeJS.Timeout }>();

/** Every key from a previous run is removed at start, so a restart really ends their life. */
export function wipeTempKeys() {
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* nothing to remove */ }
}

/** Accepts a private key in PEM or OpenSSH format; refuses anything else (public keys, certificates, other files). */
export function looksLikePrivateKey(text: unknown): text is string {
  return typeof text === 'string' && text.length > 80 && text.length < 20_000
    && /-----BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(text)
    && /-----END (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(text);
}

export function saveTempKey(text: string, name: string) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(DIR, 0o700);
  const id = crypto.randomBytes(8).toString('hex');
  const file = path.join(DIR, `${id}.pem`);
  // Normalise line endings and end with a newline: ssh rejects a key that arrives with Windows line breaks.
  fs.writeFileSync(file, text.replace(/\r\n?/g, '\n').trim() + '\n', { mode: 0o600 });
  const expires = Date.now() + ttlMs();
  const timer = setTimeout(() => removeTempKey(id), ttlMs());
  timer.unref();
  live.set(id, { file, name: String(name).slice(0, 80), expires, timer });
  return { id, path: file, expires: new Date(expires).toISOString() };
}

export function removeTempKey(id: string): boolean {
  const k = live.get(id);
  if (!k) return false;
  clearTimeout(k.timer);
  try { fs.rmSync(k.file, { force: true }); } catch { /* already gone */ }
  live.delete(id);
  return true;
}

export const listTempKeys = () => [...live.entries()].map(([id, k]) => ({ id, name: k.name, path: k.file, expires: new Date(k.expires).toISOString() }));

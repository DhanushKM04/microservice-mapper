#!/usr/bin/env node
'use strict';
/**
 * The sign-in service behind nginx. No dependencies.
 *
 *   node deploy/auth.cjs serve                       listen on 127.0.0.1:3099 (what the systemd unit runs)
 *   node deploy/auth.cjs set-password <password> [user]   write /etc/mapper-auth.json (user defaults to "mapper")
 *
 * nginx asks GET /auth/check for every protected request (auth_request). The browser signs in from /login, which posts to
 * POST /auth/login; a correct password sets a signed, HttpOnly session cookie. Passwords are stored as scrypt hashes.
 * Wrong passwords are rate limited per address: 5 failures in 10 minutes, then a 429 until the window passes.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');

const FILE = process.env.AUTH_FILE || '/etc/mapper-auth.json';
const PORT = Number(process.env.AUTH_PORT || 3099);
const COOKIE = 'mm_session';
const DAY = 86_400;
const MAX_FAILS = 5, WINDOW_MS = 10 * 60_000;

const hash = (password, salt) => crypto.scryptSync(String(password), salt, 32).toString('hex');
const sign = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const load = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));

function setPassword(password, user = 'mapper') {
  if (!password || password.length < 1) { console.error('usage: node deploy/auth.cjs set-password <password> [user]'); process.exit(2); }
  let secret;
  try { secret = load().secret; } catch { /* first time */ }
  secret = secret || crypto.randomBytes(32).toString('hex');
  const salt = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(FILE, JSON.stringify({ user, salt, hash: hash(password, salt), secret }, null, 2), { mode: 0o600 });
  console.log(`password set for "${user}" in ${FILE}`);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return out;
}

function validSession(cfg, cookieHeader) {
  const raw = parseCookies(cookieHeader)[COOKIE];
  if (!raw) return false;
  const [exp, sig] = raw.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return same(sig, sign(cfg.secret, exp));
}

const fails = new Map(); // address -> [timestamps]
const limited = (ip) => { const now = Date.now(); const list = (fails.get(ip) || []).filter((t) => now - t < WINDOW_MS); fails.set(ip, list); return list.length >= MAX_FAILS ? Math.ceil((WINDOW_MS - (now - list[0])) / 1000) : 0; };
const failed = (ip) => fails.set(ip, [...(fails.get(ip) || []), Date.now()]);

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 4096) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function serve() {
  http.createServer(async (req, res) => {
    const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
    const json = (code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
    let cfg;
    try { cfg = load(); } catch { return json(503, { error: 'sign-in is not configured on this server' }); }

    if (req.method === 'GET' && req.url === '/auth/check') { res.writeHead(validSession(cfg, req.headers.cookie) ? 204 : 401); return res.end(); }

    if (req.method === 'POST' && req.url === '/auth/login') {
      const wait = limited(ip);
      if (wait) return json(429, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 90 ? 's' : ''}.` }, { 'retry-after': String(wait) });
      const body = await readBody(req);
      const ok = same(body.user ?? '', cfg.user) & same(hash(body.password ?? '', cfg.salt), cfg.hash);
      if (!ok) { failed(ip); await new Promise((r) => setTimeout(r, 400)); return json(401, { error: 'That username or password is not right.' }); }
      fails.delete(ip);
      const maxAge = (body.remember ? 30 : 1) * DAY;
      const exp = String(Math.floor(Date.now() / 1000) + maxAge);
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return json(200, { ok: true }, { 'set-cookie': `${COOKIE}=${exp}.${sign(cfg.secret, exp)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}` });
    }

    if (req.method === 'POST' && req.url === '/auth/logout') return json(200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` });

    json(404, { error: 'not found' });
  }).listen(PORT, '127.0.0.1', () => console.log(`mapper sign-in service on 127.0.0.1:${PORT}`));
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'set-password') setPassword(args[0], args[1]);
else if (cmd === 'serve' || !cmd) serve();
else { console.error('usage: node deploy/auth.cjs serve | set-password <password> [user]'); process.exit(2); }

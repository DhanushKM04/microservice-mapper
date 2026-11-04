/**
 * Optional sign-in for a public deployment. Off unless MAPPER_AUTH_USER and MAPPER_AUTH_PASSWORD are set, so local use
 * is unchanged. When on, every /api route (except the token-protected /api/ingest) and the WebSocket need a signed session
 * cookie; nginx also asks /auth/check before serving the dashboard files.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, NextFunction, Request, Response } from 'express';
import { rateLimit, tokenEquals, isLoopback } from './security.js';

const USER = process.env.MAPPER_AUTH_USER ?? '';
const PASSWORD = process.env.MAPPER_AUTH_PASSWORD ?? '';
const SECRET = process.env.MAPPER_SESSION_SECRET || crypto.randomBytes(32).toString('hex'); // random per start if unset: sessions end on restart
const COOKIE = 'mm_session';
const SHORT_MS = 12 * 3600_000;
const LONG_MS = 30 * 24 * 3600_000;

export const authEnabled = () => !!USER && !!PASSWORD;

const sign = (payload: string) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

function issue(remember: boolean): { value: string; ms: number } {
  const ms = remember ? LONG_MS : SHORT_MS;
  const payload = Buffer.from(JSON.stringify({ u: USER, exp: Date.now() + ms })).toString('base64url');
  return { value: `${payload}.${sign(payload)}`, ms };
}

function cookieOf(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
}

/** True when the Cookie header carries an unexpired session signed by this server. */
export function sessionValid(cookieHeader: string | undefined): boolean {
  if (!authEnabled()) return true;
  const v = cookieOf(cookieHeader);
  if (!v) return false;
  const [payload, sig] = v.split('.');
  if (!payload || !sig || !tokenEquals(sig, sign(payload))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}

function clientKey(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return isLoopback(req.socket.remoteAddress) && fwd ? fwd : req.socket.remoteAddress ?? 'unknown';
}

const secure = (req: Request) => req.headers['x-forwarded-proto'] === 'https';
const setCookie = (req: Request, res: Response, value: string, maxAgeMs?: number) =>
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}${maxAgeMs ? `; Max-Age=${Math.floor(maxAgeMs / 1000)}` : ''}`);

/** Everything under /api (except ingest) needs the session when sign-in is on. */
export function requireSession(req: Request, res: Response, next: NextFunction) {
  if (!authEnabled() || req.path === '/ingest' || sessionValid(req.headers.cookie)) return next();
  res.status(401).json({ error: 'Sign in required' });
}

export function mountAuth(app: Express) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const loginHtml = () => fs.readFileSync(path.join(here, '..', 'auth', 'login.html'), 'utf8');
  const failures = new Map<string, { n: number; reset: number }>();

  // Which commit is running here. Public on purpose (a short hash and a time) so CI and the dashboard can compare it with git.
  app.get('/version', (_req, res) => {
    const file = path.join(process.cwd(), '..', 'VERSION');
    try {
      const version = fs.readFileSync(file, 'utf8').trim() || 'unknown';
      let number: string | null = null;
      try { number = JSON.parse(fs.readFileSync(path.join(process.cwd(), '..', 'VERSION.json'), 'utf8')).number ?? null; } catch { /* no number stamped yet */ }
      res.json({ version, number, httpsHost: process.env.MAPPER_HTTPS_HOST || null, deployedAt: fs.statSync(file).mtime.toISOString() });
    } catch { res.json({ version: 'unknown', number: null, httpsHost: process.env.MAPPER_HTTPS_HOST || null, deployedAt: null }); }
  });

  app.get('/login', (req, res) => {
    if (authEnabled() && sessionValid(req.headers.cookie)) return res.redirect('/');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'");
    res.type('html').send(loginHtml());
  });

  app.post('/auth/login', rateLimit({ windowMs: 15 * 60_000, max: 60 }), (req, res) => {
    if (!authEnabled()) return res.json({ ok: true });
    const key = clientKey(req), now = Date.now();
    const f = failures.get(key);
    if (f && f.reset > now && f.n >= 8) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const { user, password, remember } = req.body ?? {};
    const ok = typeof user === 'string' && typeof password === 'string' && tokenEquals(user, USER) && tokenEquals(password, PASSWORD);
    if (!ok) {
      failures.set(key, { n: f && f.reset > now ? f.n + 1 : 1, reset: f && f.reset > now ? f.reset : now + 10 * 60_000 });
      return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    failures.delete(key);
    const s = issue(remember === true);
    setCookie(req, res, s.value, remember === true ? s.ms : undefined);
    res.json({ ok: true });
  });

  app.post('/auth/logout', (req, res) => { setCookie(req, res, '', 0); res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`); res.json({ ok: true }); });
  app.get('/auth/check', (req, res) => res.status(sessionValid(req.headers.cookie) ? 200 : 401).end());
  app.get('/auth/me', (req, res) => {
    if (!authEnabled()) return res.json({ enabled: false });
    if (!sessionValid(req.headers.cookie)) return res.status(401).json({ enabled: true });
    res.json({ enabled: true, user: USER });
  });
}

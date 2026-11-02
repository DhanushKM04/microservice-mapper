/**
 * Request and input hardening shared by the REST API and the WebSocket.
 *
 * The mapper is a local operator tool: the dashboard and the server run on one machine and the server holds SSH keys'
 * paths, can open a terminal and can start load. So the rules are deliberately narrow:
 *
 *  - only the machine itself may use the API (the one exception is /api/ingest, which carries its own token),
 *  - a browser page from any other origin may not call it, and a forged Host header (DNS rebinding) is refused,
 *  - every value that ends up on an ssh or fetch command line is checked first.
 *
 * Set MAPPER_ALLOW_REMOTE=1 only when the server is put behind something that authenticates people.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const flag = (name: string) => ['1', 'true', 'yes', 'on'].includes((process.env[name] ?? '').toLowerCase());

export const allowRemote = () => flag('MAPPER_ALLOW_REMOTE');

const DEFAULT_ORIGINS = [
  'http://localhost:5173', 'http://127.0.0.1:5173', 'http://[::1]:5173',
  'http://localhost:3001', 'http://127.0.0.1:3001', 'http://[::1]:3001',
];

export function allowedOrigins(): Set<string> {
  const extra = (process.env.MAPPER_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return new Set([...DEFAULT_ORIGINS, ...extra]);
}

/** A browser always sends Origin on a cross-origin request and on every WebSocket handshake; tools such as curl send none. */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** Any page served from this machine (the dashboard moves to another port when 5173 is busy) or one listed in MAPPER_ALLOWED_ORIGINS. */
export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return LOCAL_ORIGIN.test(origin) || allowedOrigins().has(origin);
}

export function isLoopback(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/i, '');
  return a === '::1' || a === 'localhost' || a.startsWith('127.');
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** The Host header must name this machine; a rebinding page reaches 127.0.0.1 under its own hostname. */
export function hostAllowed(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.replace(/:\d+$/, '').toLowerCase();
  if (LOCAL_HOSTS.has(host)) return true;
  for (const o of allowedOrigins()) {
    try { if (new URL(o).hostname.toLowerCase() === host) return true; } catch { /* ignore a malformed entry */ }
  }
  return false;
}

/** Why a request or handshake is refused, or null when it may proceed. */
export function refusal(remoteAddress: string | undefined, origin: string | undefined, host: string | undefined): string | null {
  if (!allowRemote() && !isLoopback(remoteAddress)) return 'only this machine may use the mapper (set MAPPER_ALLOW_REMOTE=1 behind authentication to change that)';
  if (!originAllowed(origin)) return `origin ${origin} is not allowed`;
  if (!allowRemote() && !hostAllowed(host)) return `host ${host} is not allowed`;
  return null;
}

/** Express guard for everything under /api except the token-protected ingest endpoint. */
export function apiGuard(req: Request, res: Response, next: NextFunction) {
  if (req.path === '/ingest') return next();
  const why = refusal(req.socket.remoteAddress, req.headers.origin as string | undefined, req.headers.host);
  if (why) return res.status(403).json({ error: 'Forbidden', reason: why });
  next();
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/** A small fixed-window limiter, per client address. In memory, which is enough for one local server. */
export function rateLimit(opts: { windowMs: number; max: number; methods?: string[]; only?: (req: Request) => boolean }) {
  const hits = new Map<string, { n: number; reset: number }>();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, opts.windowMs).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    if (opts.methods && !opts.methods.includes(req.method)) return next();
    if (opts.only && !opts.only(req)) return next();
    const key = req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const cur = hits.get(key);
    if (!cur || cur.reset < now) { hits.set(key, { n: 1, reset: now + opts.windowMs }); return next(); }
    if (++cur.n > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((cur.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests' });
    }
    next();
  };
}

export function tokenEquals(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---- values that reach a command line or the file system ----

/** Project identifiers: short, plain, and never an object-prototype key. */
export function isSafeTargetId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)
    && !['constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf'].includes(id);
}

/** An IPv4 address, an IPv6 address or a DNS name; never anything that could be read as an ssh option. */
export function isSafeHost(h: unknown): h is string {
  if (typeof h !== 'string' || h.length === 0 || h.length > 253) return false;
  if (net.isIP(h)) return true;
  return /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(h);
}

export function isSafeUser(u: unknown): u is string {
  return typeof u === 'string' && /^[a-z_][a-z0-9_-]{0,31}$/i.test(u);
}

/** A file path for an ssh key: no NUL, no newline, not shaped like an option. */
export function isSafeKeyPath(p: unknown): p is string {
  return typeof p === 'string' && p.length > 0 && p.length < 1024 && !/[\0\r\n]/.test(p) && !p.startsWith('-');
}

// ---- outbound requests (SSRF) ----

const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata', 'instance-data']);

function isMetadataAddress(ip: string): boolean {
  const a = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(a)) return a.startsWith('169.254.') || a === '0.0.0.0';           // link-local: cloud metadata services
  const lower = a.toLowerCase();
  return lower.startsWith('fe80:') || lower.startsWith('fd00:ec2:') || lower === '::';
}

/**
 * The mapper legitimately probes private and loopback addresses (the benches, EC2 hosts), so those stay allowed.
 * What is refused: other schemes (file:, gopher:), credentials in the URL, and the cloud metadata service, whether
 * written as an address or as a name that resolves to one.
 */
export async function assertSafeOutboundUrl(raw: unknown): Promise<URL> {
  if (typeof raw !== 'string' || raw.length > 2048) throw new Error('url is required');
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('url is not valid'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('url must start with http:// or https://');
  if (u.username || u.password) throw new Error('url must not carry credentials');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (METADATA_HOSTS.has(host)) throw new Error('that address is not allowed');
  if (net.isIP(host)) {
    if (isMetadataAddress(host)) throw new Error('that address is not allowed');
  } else {
    try {
      const found = await dns.lookup(host, { all: true });
      if (found.some((f) => isMetadataAddress(f.address))) throw new Error('that address is not allowed');
    } catch (e: any) {
      if (e?.message === 'that address is not allowed') throw e;
      /* an unresolvable name fails later, in the request itself */
    }
  }
  return u;
}

# Security audit: the "20 ways vibe coders get hacked" checklist

Audit of the mapper (server, dashboard, traffic generator, remote collector) against that list, plus what else turned up
while reading the code. "Fixed" means changed in this commit and covered by a test or a live check; the live check is a
run of the real server against each attack (see the end).

| # | Item | Verdict |
|---|---|---|
| 1 | Next.js header | Not applicable (Express and Vite). `X-Powered-By` is now off, so the server does not announce its framework |
| 2 | `.git` folder exposed | Not exposed: no static serving of the repository. Servers only serve their own `public/` and build output |
| 3 | Supabase storage | Not applicable, no Supabase |
| 4 | Price from the browser | Not applicable, no payments. The equivalent here, trusting values sent by the page (target ids, hosts, users, key paths, URLs), is **fixed**: every one is validated before use |
| 5 | Credential stuffing | No login exists. The one secret, the ingest token, is compared in constant time, and wrong tries are limited to 20 a minute |
| 6 | Open database | There is no database server. Data is JSON files read and written by the server only |
| 7 | polyfill.io | No third-party scripts are loaded. The only external resource is the Google Fonts stylesheet |
| 8 | SMS pumping | Not applicable |
| 9 | Prompt injection | Not applicable: no language model is used |
| 10 | Weak JWT secret | No JWT. The ingest token's default now works from this machine only |
| 11 | Race condition | No balances or counters that money depends on. State changes go through one Node process |
| 12 | Account pre-hijacking | Not applicable, no accounts |
| 13 | Subdomain takeover | Not applicable |
| 14 | SSRF | **Fixed.** Probe, reachability, entry point and traffic URLs now refuse non-http(s) schemes, embedded credentials and the cloud metadata service (by address or by name); redirects are not followed |
| 15 | Path traversal | No endpoint takes a file name from the request. `/api/ml/source/:name` serves a fixed allow-list. SSH key and compose paths are checked for control characters and option shapes |
| 16 | Reset poisoning | Not applicable |
| 17 | Source maps | Build output has no source maps (`build.sourcemap: false`) |
| 18 | Clickjacking | **Fixed.** `X-Frame-Options: DENY` and `frame-ancestors 'none'` on the API, the dev server and the preview server |
| 19 | Open redirect | No endpoint redirects |
| 20 | User enumeration | Not applicable, no accounts |

## What else the audit found, and what changed

| Severity | Problem | Fix |
|---|---|---|
| **Critical** | The WebSocket opened a local `bash` shell for anyone who could reach port 3001, and for any web page open in the operator's browser (browsers do not apply CORS to WebSockets) | Handshake checks the client address, the `Origin` and the `Host`; the server listens on 127.0.0.1 by default; `MAPPER_TERMINAL=hosts (ssh sessions to saved projects only) or off` disables the terminal |
| **High** | `cors()` was open to every website, so a page the operator visited could drive the whole API (start load, save hosts, read key paths) | CORS allow-list (pages on localhost and `MAPPER_ALLOWED_ORIGINS`); every `/api` route except ingest refuses other machines, foreign origins and foreign `Host` headers (DNS rebinding) |
| **High** | Host, user and key values from the request reached the `ssh` command line (an address such as `-oProxyCommand=...` is an option, not a host) | Validated when saved and again before use |
| **High** | Dependencies: critical `proxy-addr`, high `body-parser`, `@grpc/grpc-js`, `follow-redirects` | `npm audit fix` in the server, traffic generator and collector: 0 remaining there except one moderate `uuid` advisory that is not reachable (see below) |
| Medium | `targetId` used as an object key: `__proto__` polluted `Object.prototype` through `/api/traffic/entrypoint` | Ids are validated and looked up with `hasOwnProperty` |
| Medium | SSH host keys were not verified at all in the collector (`ssh2` without a verifier), and the terminal used `StrictHostKeyChecking=no` | Keys are pinned on first use in `data/known_hosts.json`; a changed key is refused; the terminal uses `accept-new` |
| Medium | Traffic generator control API listened on all interfaces with no checks, and can aim load at any address | Loopback by default, origin check on the API and its WebSocket |
| Medium | Default ingest token `mapper-secret-token` accepted from anywhere | Accepted from this machine only; a collector on another host needs its own `INGEST_TOKEN` |
| Low | No rate limiting, 10 MB JSON body on every route | 600 requests a minute per client, 120 for changes; 256 KB bodies (10 MB for ingest only) |
| Low | No security headers | `nosniff`, `DENY` framing, `no-referrer`, `no-store` |

## Left as it is, on purpose

* `server/data/remote_config.json` is tracked in git although `.gitignore` lists `server/data/`. It holds host addresses and
  the **paths** of SSH keys, never the keys, and no private key was ever committed. Untracking it would delete teammates' local copies on
  their next pull, so do it together: `git rm --cached server/data/remote_config.json`, then everyone keeps their copy.
* The `uuid` advisory (moderate, `v3/v5/v6` with a caller-supplied buffer) is not reachable: the server does not import `uuid`;
  it is a transitive dependency.
* The dashboard is for one operator on one machine and has no login. If it is ever put on a network, put authentication in front
  of it first and only then set `MAPPER_ALLOW_REMOTE=1`.
* The remote collector's default token is unchanged, so a collector on a host must be started with the same `INGEST_TOKEN` as the server (the docs already say so).

## Checks that were run

`npm test`: 345 tests pass, 6 of them new (`run/tests/web-security.test.ts`). Live, against a running server: a foreign origin, a
forged `Host`, a cross-site POST, `__proto__` as a project, the metadata address, a `file://` URL, an option-shaped host and a
wrong ingest token were each refused; a WebSocket from a foreign origin got 403 and one from the dashboard connected.

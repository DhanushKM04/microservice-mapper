#!/usr/bin/env bash
# Starts the real server in a scratch directory and fires the web attacks at it. Prints one PASS or FAIL line per check.
#   npm run security-check
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TSX="$ROOT/server/node_modules/tsx/dist/cli.mjs"
PORT="${PORT:-3999}"; B="http://127.0.0.1:$PORT"
WORK="$(mktemp -d)"; cd "$WORK"
MAPPER_PUBLIC_URL="$B" PORT="$PORT" node "$TSX" "$ROOT/server/index.ts" > server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -rf "$WORK"' EXIT
for _ in $(seq 1 30); do curl -s -o /dev/null "$B/api/status" && break; sleep 0.5; done
pass=0; fail=0
check() {  # name, expected, actual
  if [ "$2" = "$3" ]; then printf 'PASS  %-46s expected %-4s got %s\n' "$1" "$2" "$3"; pass=$((pass+1))
  else printf 'FAIL  %-46s expected %-4s got %s\n' "$1" "$2" "$3"; fail=$((fail+1)); fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
JSON='Content-Type: application/json'
check "dashboard call from this machine"            200 "$(code $B/api/status)"
check "dashboard page origin (localhost:5173)"      200 "$(code -H 'Origin: http://localhost:5173' $B/api/status)"
check "foreign website origin"                      403 "$(code -H 'Origin: https://evil.example' $B/api/status)"
check "cross-site POST (CSRF)"                      403 "$(code -X POST -H 'Origin: https://evil.example' -H 'Content-Type: text/plain' -d '{}' $B/api/traffic/stop)"
check "forged Host header (DNS rebinding)"          403 "$(code -H 'Host: attacker.example' $B/api/status)"
check "project named __proto__ (prototype pollution)" 400 "$(code -X POST -H "$JSON" -d '{"targetId":"__proto__","url":"http://x.example"}' $B/api/traffic/entrypoint)"
check "ssh host shaped like an option (-oProxyCommand)" 400 "$(code -X POST -H "$JSON" -d '{"targetId":"t1","ec2PublicIp":"-oProxyCommand=id","sshUsername":"ubuntu","sshKeyPath":"k"}' $B/api/config/remote)"
check "file:// URL in a probe (SSRF)"               400 "$(code -X POST -H "$JSON" -d '{"url":"file:///etc/passwd"}' $B/api/traffic/entrypoint/probe)"
R=$(curl -s "$B/api/targets/x/reachability?url=http://169.254.169.254/latest/meta-data/")
check "cloud metadata address (SSRF)"               "that address is not allowed" "$(echo "$R" | sed -n 's/.*"message":"\([^"]*\)".*/\1/p')"
check "ingest with a wrong token"                   401 "$(code -X POST -H 'Authorization: Bearer nope' -H "$JSON" -d '{}' $B/api/ingest)"
check "ingest with the local default token, empty body" 400 "$(code -X POST -H 'Authorization: Bearer mapper-secret-token' -H "$JSON" -d '{}' $B/api/ingest)"
H=$(curl -s -D - -o /dev/null $B/api/status | tr -d '\r')
check "X-Frame-Options: DENY on every response"     "yes" "$(echo "$H" | grep -qi '^x-frame-options: deny' && echo yes || echo no)"
check "framework banner (X-Powered-By) removed"     "yes" "$(echo "$H" | grep -qi '^x-powered-by' && echo no || echo yes)"
cat > ws.mjs <<JS
import WebSocket from '$ROOT/server/node_modules/ws/wrapper.mjs';
const t=(o)=>new Promise(r=>{const w=new WebSocket('ws://127.0.0.1:$PORT/',{headers:o?{Origin:o}:{}});w.on('open',()=>{w.close();r('open')});w.on('unexpected-response',(q,s)=>r(String(s.statusCode)));w.on('error',e=>r('err'))});
console.log(await t('https://evil.example'), await t('http://localhost:5173'));
process.exit(0);
JS
read -r WS_EVIL WS_OK < <(node ws.mjs)
check "WebSocket (terminal) from a foreign origin"  403 "$WS_EVIL"
check "WebSocket from the dashboard origin"         open "$WS_OK"
echo "-- $pass passed, $fail failed"
[ "$fail" -eq 0 ]

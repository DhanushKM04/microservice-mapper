#!/usr/bin/env bash
# Self-test of a deployed mapper: services, sign-in, public ports, disk, keys, benches. Safe to run any time.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
bad=0; ok() { echo "  ok    $*"; }; no() { echo "  FAIL  $*"; bad=1; }; note() { echo "  note  $*"; }
echo "== services"
for s in mapper traffic-gen mapper-self nginx; do systemctl is-active --quiet "$s" && ok "$s running" || no "$s not running (journalctl -u $s -n 30)"; done
systemctl is-active --quiet mapper-autoupdate.timer && ok "auto-update timer on (checks GitHub every 10 min and at boot)" || note "auto-update timer is off"
[ -s "$TOKEN_FILE" ] || [ -d "$APP_DIR/.git" ] && ok "git access for auto-update configured" || note "auto-update needs GitHub access once: GITHUB_TOKEN=... bash deploy/setup-git.sh"
echo "== sign-in"
c=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/login);       [ "$c" = 200 ] && ok "login page (HTTP 200)" || no "login page HTTP $c"
c=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/api/graph);   [ "$c" = 401 ] && ok "API refuses visitors who are not signed in" || no "API answered HTTP $c without sign-in (expected 401)"
echo "== version"
note "running: v$(node -p "require('$APP_DIR/VERSION.json').number" 2>/dev/null || echo unknown)  (commit $(cut -c1-12 "$APP_DIR/VERSION" 2>/dev/null))"
echo "== public ports (nginx)"
for p in 80 23000 23001 23100 28100 28101 28102 29000 29001 29100; do ss -ltn | grep -q ":$p " && ok "port $p" || no "nothing listens on $p"; done
IP=$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null | xargs -I{} curl -fsS -m 3 -H 'X-aws-ec2-metadata-token: {}' http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null)
note "the AWS security group must allow 80 and 23000 23001 23100 28100 28101 28102 29000 29001 29100 (TCP) to whoever uses the dashboard"
echo "== resources"
used=$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}'); [ "$used" -lt 90 ] && ok "disk ${used}% used" || no "disk ${used}% used: enlarge the volume"
free -m | awk '/Mem:/ {print "  note  RAM " $2 " MB, swap used " $3 " MB total"}' >/dev/null; note "$(free -m | awk '/Mem:/ {print "RAM "$2" MB"} /Swap:/ {print ", swap "$2" MB"}' | tr -d '\n')"
echo "== keys and benches"
ls ~/.ssh/*.pem >/dev/null 2>&1 && ok "bench key(s): $(ls ~/.ssh/*.pem | xargs -n1 basename | tr '\n' ' ')" || no "no .pem in ~/.ssh: scp the bench key there (chmod 600)"
bash "$APP_DIR/deploy/hosts.sh" list 2>/dev/null | sed 's/^/  /'
echo "== tunnels (Consoles page -> Open tunnels)"
for s in /tmp/mapper-labs-*.sock; do [ -S "$s" ] && note "open: $(basename "$s" .sock | sed 's/mapper-labs-//')"; done
echo; [ "$bad" = 0 ] && echo "ALL GOOD: http://${IP:-<server-ip>}/" || echo "Some checks failed: see FAIL lines above."
exit $bad

#!/usr/bin/env bash
# Build a Ledgerline or ShopFlow bench host from a bare Ubuntu instance, the way the original hosts were set up, and connect the mapper to it.
#
#   npm run bench-setup -- ledgerline 13.127.153.83 "$HOME/Downloads/ledgerline-key (1).pem"
#   npm run bench-setup -- shopflow   <ip>          ~/Downloads/sock-shop-key.pem        [ssh-user, default ubuntu]
#
# On the host:   Docker, git, make, node 18, 4 GB swap; the bench repo (github.com/Royson-salis-18/bench-2 for ledgerline, bench-1 for
#                shopflow, branch "faultlab" so lab/faultlab is included) in ~/bench; `make bench` = the app + Prometheus + Grafana + Loki +
#                Promtail + docker-exporter (all monitoring on localhost); promtail memory 256 MB; the FaultLab panel on 127.0.0.1:8099;
#                calm organic traffic of 8 requests/s (30 makes these 2-CPU boxes show errors before anything is injected).
# In the mapper: the project is registered with this IP and key, its entry point pinned, and the Grafana + FaultLab tunnels opened.
#
# Security group: open 22 (your IP) and the app port (8081 ledgerline, 8080 shopflow). Nothing else.
# Safe to run again: every step checks before it changes anything.
set -uo pipefail
SUBJECT="${1:?usage: npm run bench-setup -- <ledgerline|shopflow> <public-ip> <key.pem> [ssh-user]}"
IP="${2:?public ip}"; KEY="${3:?path to the .pem key}"; USER_NAME="${4:-ubuntu}"
MAPPER="${MAPPER_URL:-http://localhost:3001}"
case "$SUBJECT" in
  ledgerline) REPO=bench-2; PORT=8081 ;;
  shopflow)   REPO=bench-1; PORT=8080 ;;
  *) echo "subject must be ledgerline or shopflow" >&2; exit 2 ;;
esac
[ -f "$KEY" ] || { echo "key not found: $KEY" >&2; exit 1; }
chmod 400 "$KEY"
SSH=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=15 "$USER_NAME@$IP")
step() { printf '\n== %s\n' "$*"; }

step "1/7 waiting for ssh on $IP (up to 5 minutes)"
for i in $(seq 1 30); do "${SSH[@]}" true 2>/dev/null && break; [ "$i" = 30 ] && { echo "ssh never answered. Is the instance Running (2/2 checks), is port 22 open to your IP, is this the right key/user?" >&2; exit 1; }; sleep 10; done
"${SSH[@]}" 'echo "logged in as $(whoami) on $(hostname)"; . /etc/os-release; echo $PRETTY_NAME; nproc; free -m | sed -n 2p; df -h / | tail -1'

step "2/7 packages: docker, git, make, node, swap"
"${SSH[@]}" 'bash -s' <<'REMOTE'
set -e
SUDO=sudo
if ! command -v docker >/dev/null || ! command -v git >/dev/null || ! command -v make >/dev/null || ! command -v node >/dev/null; then
  $SUDO apt-get update -y >/dev/null
  $SUDO apt-get install -y git make curl ca-certificates nodejs >/dev/null
  command -v docker >/dev/null || curl -fsSL https://get.docker.com | $SUDO sh >/dev/null 2>&1
fi
$SUDO systemctl enable --now docker >/dev/null 2>&1 || true
$SUDO usermod -aG docker "$USER" || true
if ! swapon --show | grep -q .; then
  $SUDO fallocate -l 4G /swapfile && $SUDO chmod 600 /swapfile && $SUDO mkswap /swapfile >/dev/null && $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
fi
echo "docker $($SUDO docker --version | cut -d' ' -f3 | tr -d ,), node $(node -v), swap $(swapon --show --noheadings | awk '{print $3}' | head -1)"
REMOTE

step "3/7 bench repo ($REPO, branch faultlab) and the stack (first run builds images: several minutes)"
"${SSH[@]}" "BRANCH=faultlab bash -s -- $SUBJECT" <<REMOTE
set -e
if [ ! -d ~/bench/.git ]; then
  curl -fsSL https://raw.githubusercontent.com/Royson-salis-18/$REPO/faultlab/bootstrap/ec2-setup.sh -o /tmp/ec2-setup.sh
  BRANCH=faultlab bash /tmp/ec2-setup.sh $SUBJECT
else
  git -C ~/bench fetch --depth 1 origin faultlab && git -C ~/bench checkout -q FETCH_HEAD
  sudo chown -R "\$USER:\$USER" ~/bench
  cd ~/bench/$SUBJECT && sudo make bench || true
fi
# the bootstrap ran make as root: hand the files back, or later plain \`make\` fails with "Permission denied: .rendered"
sudo chown -R "\$USER:\$USER" ~/bench
REMOTE

step "4/7 monitoring memory (promtail 256 MB: at 128 MB it sat at 87% and the mapper flagged it before any fault)"
"${SSH[@]}" "bash -s" <<REMOTE
cd ~/bench/$SUBJECT
sed -i '/^  promtail:/,/^  [a-z-]*:/ s/mem_limit: 128m/mem_limit: 256m/' docker-compose.obs.yml
sg docker -c "docker update --memory 256m --memory-swap 256m $SUBJECT-obs-promtail-1" 2>&1 | tail -1
REMOTE

step "5/7 FaultLab panel on 127.0.0.1:8099 and calm traffic (8 requests/s, organic)"
"${SSH[@]}" "bash -s" <<REMOTE
cd ~/bench
if ! curl -s -m 3 -o /dev/null http://127.0.0.1:8099/; then
  (sg docker -c "nohup node lab/faultlab/panel.mjs $SUBJECT --port 8099 > ~/faultlab-panel.log 2>&1 < /dev/null &"); sleep 3
fi
curl -s -m 5 -o /dev/null -w "panel http %{http_code}\n" http://127.0.0.1:8099/
curl -s -m 60 -X POST http://127.0.0.1:8099/api/traffic -H 'x-panel: 1' -H 'content-type: application/json' -d '{"action":"start","baseRps":8,"mode":"organic"}'; echo
REMOTE

step "6/7 the app answers from here?"
for i in $(seq 1 12); do c=$(curl -s -m 6 -o /dev/null -w '%{http_code}' "http://$IP:$PORT/"); [ "$c" != "000" ] && break; sleep 10; done
if [ "$c" = "000" ]; then echo "  no answer on http://$IP:$PORT/  -> open TCP $PORT in the instance's security group"; else echo "  http://$IP:$PORT/ -> $c"; fi

step "7/7 the mapper"
if curl -s -m 5 "$MAPPER/api/status" >/dev/null 2>&1; then
  curl -s -m 20 -X POST "$MAPPER/api/config/remote" -H 'content-type: application/json' \
    -d "{\"targetId\":\"$SUBJECT\",\"projectName\":\"$SUBJECT\",\"ec2PublicIp\":\"$IP\",\"sshKeyPath\":\"$KEY\",\"sshUsername\":\"$USER_NAME\"}" >/dev/null && echo "  registered $SUBJECT at $IP"
  curl -s -m 10 -X POST "$MAPPER/api/traffic/entrypoint" -H 'content-type: application/json' -d "{\"targetId\":\"$SUBJECT\",\"url\":\"http://$IP:$PORT\"}" >/dev/null && echo "  entry point pinned: http://$IP:$PORT"
  curl -s -m 120 -X POST "$MAPPER/api/discovery/refresh" -H 'content-type: application/json' -d "{\"targetId\":\"$SUBJECT\"}" >/dev/null
  node "$(dirname "$0")/labs.mjs" up "$SUBJECT" || true
else
  echo "  the mapper is not running at $MAPPER: start it (npm run dev), then run:"
  echo "    npm run hosts -- set $SUBJECT $IP && npm run hosts -- key $SUBJECT \"$KEY\""
fi
echo; echo "Next: npm run preflight   (GO = ready; give the services a minute to appear first)"

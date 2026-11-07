#!/usr/bin/env bash
# One-shot installer for Ubuntu 22.04/24.04 (amd64 or arm64). Run ON the EC2 instance, from the repo root:
#     bash deploy/install.sh            # then open  http://<public-ip>/   (user: mapper, password printed at the end)
# Re-running is safe: it rebuilds and restarts, and keeps the existing password and token.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${SUDO_USER:-$USER}"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"

. "$APP_DIR/deploy/lib.sh"
echo "== disk"
free_disk
echo "== memory check"
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
echo "RAM: ${MEM_MB} MB"
if [ "$MEM_MB" -lt 1900 ]; then
  echo "WARNING: under 2 GB RAM. Adding swap so the build and the ML models fit; use t3.small or larger for comfortable running."
fi
if ! swapon --show | grep -q .; then
  SWAP_MB=2048; [ "$MEM_MB" -ge 3500 ] && SWAP_MB=1024
  $SUDO fallocate -l ${SWAP_MB}M /swapfile && $SUDO chmod 600 /swapfile && $SUDO mkswap /swapfile >/dev/null && $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
fi

echo "== packages"
$SUDO apt-get update -y
$SUDO apt-get install -y curl ca-certificates git nginx openssl python3 python3-venv python3-pip openssh-client
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -
  $SUDO apt-get install -y nodejs
fi

echo "== dependencies and build"
cd "$APP_DIR"
export NODE_OPTIONS="--max-old-space-size=768"
npm run install:all
# Build beside the live folder and swap it in only when the build worked, so a failed or slow build never leaves nginx with no dashboard.
(cd client && rm -rf dist-new && npx tsc -b && npx vite build --outDir dist-new --emptyOutDir)
rm -rf client/dist-old; [ -d client/dist ] && mv client/dist client/dist-old; mv client/dist-new client/dist; rm -rf client/dist-old
python3 -m venv "$APP_DIR/.venv"
"$APP_DIR/.venv/bin/pip" install --quiet -r ml/requirements.txt
mkdir -p "$APP_DIR/server/data"

echo "== configuration"
PUBLIC_IP="$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null \
  | xargs -I{} curl -fsS -m 3 -H 'X-aws-ec2-metadata-token: {}' http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)"
[ -z "$PUBLIC_IP" ] && PUBLIC_IP="$(curl -fsS -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)"
ORIGIN="${MAPPER_PUBLIC_ORIGIN:-http://${PUBLIC_IP:-localhost}}"
DOMAIN="$(cat /etc/mapper-domain 2>/dev/null || true)"
ORIGINS="$ORIGIN"; [ -n "$DOMAIN" ] && ORIGINS="$ORIGIN,https://$DOMAIN"
if [ -f /etc/mapper.env ]; then TOKEN="$(grep '^INGEST_TOKEN=' /etc/mapper.env | cut -d= -f2)"; else TOKEN="$(openssl rand -hex 24)"; fi
PASS=""
if [ -n "${MAPPER_PASSWORD:-}" ]; then
  # a fixed password you choose:  MAPPER_PASSWORD=yourpass bash deploy/install.sh   (set again on every run)
  PASS="$MAPPER_PASSWORD"; AUTH_PASS="$PASS"
  if [ -f /etc/mapper.env ] && grep -q '^MAPPER_SESSION_SECRET=' /etc/mapper.env; then SESSION_SECRET="$(grep '^MAPPER_SESSION_SECRET=' /etc/mapper.env | cut -d= -f2)"; else SESSION_SECRET="$(openssl rand -hex 32)"; fi
elif [ -f /etc/mapper.env ] && grep -q '^MAPPER_AUTH_PASSWORD=' /etc/mapper.env; then
  AUTH_PASS="$(grep '^MAPPER_AUTH_PASSWORD=' /etc/mapper.env | cut -d= -f2)"; SESSION_SECRET="$(grep '^MAPPER_SESSION_SECRET=' /etc/mapper.env | cut -d= -f2)"
else
  PASS="$(openssl rand -base64 15 | tr -d '/+=' | cut -c1-16)"; AUTH_PASS="$PASS"; SESSION_SECRET="$(openssl rand -hex 32)"
fi
$SUDO tee /etc/mapper.env >/dev/null <<ENV
PORT=3001
HOST=127.0.0.1
MAPPER_ALLOWED_ORIGINS=${ORIGINS}
MAPPER_TERMINAL=hosts
MAPPER_AUTO_TUNNELS=1
${DOMAIN:+MAPPER_HTTPS_HOST=${DOMAIN}}
MAPPER_CONSOLES_PUBLIC=1
INGEST_TOKEN=${TOKEN}
MAPPER_AUTH_USER=mapper
MAPPER_AUTH_PASSWORD=${AUTH_PASS}
MAPPER_SESSION_SECRET=${SESSION_SECRET}
PYTHON=${APP_DIR}/.venv/bin/python
TRAFFIC_GEN_HOST=127.0.0.1
SELF_PUBLIC_IP=${PUBLIC_IP}
NODE_OPTIONS=--max-old-space-size=512
ENV
$SUDO chmod 640 /etc/mapper.env; $SUDO chgrp "$RUN_USER" /etc/mapper.env 2>/dev/null || true

echo "== services"
for f in mapper traffic-gen mapper-self; do
  sed -e "s#__APP_DIR__#${APP_DIR}#g" -e "s#__USER__#${RUN_USER}#g" "deploy/$f.service" | $SUDO tee /etc/systemd/system/$f.service >/dev/null
done
bash "$APP_DIR/deploy/render-nginx.sh"
$SUDO chmod o+x "$(dirname "$APP_DIR")" 2>/dev/null || true
$SUDO nginx -t
$SUDO systemctl daemon-reload
$SUDO systemctl enable --now mapper traffic-gen mapper-self
$SUDO systemctl restart mapper traffic-gen mapper-self nginx
$SUDO systemctl enable nginx

bash "$APP_DIR/deploy/record-version.sh" || true
bash "$APP_DIR/deploy/enable-autoupdate.sh" || true
echo "== waiting for the server"
for i in $(seq 1 40); do curl -fsS http://127.0.0.1:3001/login >/dev/null 2>&1 && break; sleep 2; done
curl -fsS -o /dev/null -w "server answers: HTTP %{http_code}\n" http://127.0.0.1:3001/login || echo "server did not answer: journalctl -u mapper -n 50"

# Secure address for installing the phone app (Android needs https). Free certificate, no domain needed; skipped if it fails or MAPPER_HTTPS=off.
TRIED="$HOME/.mapper-https-tried"
if [ "${MAPPER_HTTPS:-auto}" != off ] && [ -z "$DOMAIN" ] && [ "${ORIGIN#http://}" != "localhost" ] && [ -z "$(find "$TRIED" -mmin -1440 2>/dev/null)" ]; then
  echo "== https (for installing the app on a phone)"
  touch "$TRIED"   # one attempt a day at most, so a refusal never slows every update
  bash "$APP_DIR/deploy/enable-https.sh" || echo "https was not enabled (the http address still works). Retry later: bash deploy/enable-https.sh"
  DOMAIN="$(cat /etc/mapper-domain 2>/dev/null || true)"
fi

cat <<DONE

Done.  Open:  ${ORIGIN}/
  login: mapper / ${PASS:-(unchanged: see MAPPER_AUTH_PASSWORD in /etc/mapper.env)}
  collector token (INGEST_TOKEN): see /etc/mapper.env
Logs: journalctl -u mapper -f      Status: systemctl status mapper traffic-gen mapper-self nginx
Next: copy your sock-shop-key.pem to ~/.ssh/ ON THE SERVER (chmod 600) and set the key path in the Hosts page.
DONE

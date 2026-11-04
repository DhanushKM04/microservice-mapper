#!/usr/bin/env bash
# Docker install, for ANY AWS account or other Ubuntu host with a public address. Run on the host, from the repo root:
#     bash deploy/docker/install.sh                       (optionally MAPPER_PASSWORD=choose MAPPER_PUBLIC_ORIGIN=https://name)
# It runs the mapper as two containers (mapper-server, mapper-web) and registers THIS host as a target, so the mapper
# shows its own containers. Other hosts (benches in this or another AWS account) are added in the dashboard or with
# deploy/hosts.sh. Nothing here depends on an IP, account, region or key name. Re-running updates in place.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP_DIR="$(cd "$HERE/../.." && pwd)"
RUN_USER="${SUDO_USER:-$USER}"; SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
cd "$APP_DIR"

MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "$MEM_MB" -lt 1900 ] && echo "WARNING: ${MEM_MB} MB RAM. Use 2 GB or more (t3.small); swap is added so the build can finish."
if ! swapon --show | grep -q .; then
  $SUDO fallocate -l 2G /swapfile && $SUDO chmod 600 /swapfile && $SUDO mkswap /swapfile >/dev/null && $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
fi

echo "== docker"
$SUDO apt-get update -y && $SUDO apt-get install -y curl ca-certificates openssl openssh-server
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | $SUDO sh; fi
$SUDO systemctl enable --now docker ssh 2>/dev/null || $SUDO systemctl enable --now ssh 2>/dev/null || true
$SUDO usermod -aG docker "$RUN_USER" 2>/dev/null || true
DC="$SUDO docker compose -f $HERE/docker-compose.yml"
# the earlier systemd install (deploy/install.sh) uses the same ports
$SUDO systemctl disable --now mapper traffic-gen nginx 2>/dev/null || true

echo "== configuration"
imds() { local t; t="$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null)" || return 0
         curl -fsS -m 3 -H "X-aws-ec2-metadata-token: $t" "http://169.254.169.254/latest/meta-data/$1" 2>/dev/null || true; }
PUBLIC_IP="$(imds public-ipv4)"; [ -z "$PUBLIC_IP" ] && PUBLIC_IP="$(curl -fsS -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)"
PRIVATE_IP="$(imds local-ipv4)"; [ -z "$PRIVATE_IP" ] && PRIVATE_IP="$(hostname -I | awk '{print $1}')"
ORIGIN="${MAPPER_PUBLIC_ORIGIN:-http://${PUBLIC_IP:-localhost}}"
ENVF="$HERE/mapper.env"; get() { grep "^$1=" "$ENVF" 2>/dev/null | cut -d= -f2- || true; }
TOKEN="$(get INGEST_TOKEN)"; [ -z "$TOKEN" ] && TOKEN="$(openssl rand -hex 24)"
SECRET="$(get MAPPER_SESSION_SECRET)"; [ -z "$SECRET" ] && SECRET="$(openssl rand -hex 32)"
SHOWN=""; AUTH_PASS="$(get MAPPER_AUTH_PASSWORD)"
if [ -n "${MAPPER_PASSWORD:-}" ]; then AUTH_PASS="$MAPPER_PASSWORD"; SHOWN="$AUTH_PASS"
elif [ -z "$AUTH_PASS" ]; then AUTH_PASS="$(openssl rand -base64 15 | tr -d '/+=' | cut -c1-16)"; SHOWN="$AUTH_PASS"; fi
umask 077
cat > "$ENVF" <<ENV
MAPPER_ALLOWED_ORIGINS=${ORIGIN}
MAPPER_TERMINAL=off
MAPPER_CONSOLES_PUBLIC=1
MAPPER_TUNNEL_BIND=0.0.0.0
INGEST_TOKEN=${TOKEN}
MAPPER_AUTH_USER=mapper
MAPPER_AUTH_PASSWORD=${AUTH_PASS}
MAPPER_SESSION_SECRET=${SECRET}
NODE_OPTIONS=--max-old-space-size=600
ENV

echo "== key the mapper uses to reach this host (and a place for the keys of other hosts)"
mkdir -p "$HERE/ssh"
[ -f "$HERE/ssh/id_ed25519" ] || ssh-keygen -q -t ed25519 -N '' -C mapper-self -f "$HERE/ssh/id_ed25519"
HOME_DIR="$(getent passwd "$RUN_USER" | cut -d: -f6)"
mkdir -p "$HOME_DIR/.ssh"; touch "$HOME_DIR/.ssh/authorized_keys"
grep -qF "$(cut -d' ' -f2 "$HERE/ssh/id_ed25519.pub")" "$HOME_DIR/.ssh/authorized_keys" || cat "$HERE/ssh/id_ed25519.pub" >> "$HOME_DIR/.ssh/authorized_keys"
chmod 700 "$HOME_DIR/.ssh"; chmod 600 "$HOME_DIR/.ssh/authorized_keys"; $SUDO chown -R "$RUN_USER" "$HOME_DIR/.ssh" 2>/dev/null || true
chmod 755 "$HERE/ssh"; chmod 644 "$HERE/ssh/id_ed25519" "$HERE/ssh/id_ed25519.pub"   # read-only mount, root inside the container; the folder is private to this checkout

echo "== register this host as a target (only if the data volume has no hosts yet)"
$SUDO docker volume create mapper_mapper-data >/dev/null
$SUDO docker run --rm -v mapper_mapper-data:/d alpine sh -c "[ -s /d/remote_config.json ] || cat > /d/remote_config.json" <<JSON
{
  "mapper-self": {
    "sshUsername": "${RUN_USER}",
    "sshKeyPath": "/root/.ssh/id_ed25519",
    "displayName": "Microservice Mapper (this host)",
    "ec2PublicIp": "${PRIVATE_IP}",
    "updatedAt": "$(date -u +%FT%TZ)"
  }
}
JSON

echo "== build and start (the first build takes a few minutes)"
$DC up -d --build
echo "== waiting for the server"
for i in $(seq 1 60); do $SUDO docker exec mapper-server curl -fs http://127.0.0.1:3001/auth/me >/dev/null 2>&1 && break; sleep 3; done
$SUDO docker exec mapper-server curl -fs -o /dev/null -w "server answers: HTTP %{http_code}\n" http://127.0.0.1:3001/auth/me || echo "not answering: sudo docker logs mapper-server"

cat <<DONE

Done.  Open:  ${ORIGIN}/
  login: mapper / ${SHOWN:-(unchanged: MAPPER_AUTH_PASSWORD in deploy/docker/mapper.env)}
  The target "Microservice Mapper (this host)" shows mapper-server and mapper-web mapping themselves.
Logs: sudo docker logs -f mapper-server        Update: git pull && bash deploy/docker/install.sh
Other hosts: bash deploy/hosts.sh add <name> <public-ip> [ssh-user]   (key goes in deploy/docker/ssh/, see deploy/README.md)
DONE

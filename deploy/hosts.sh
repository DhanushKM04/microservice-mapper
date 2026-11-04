#!/usr/bin/env bash
# Add or change the hosts the mapper maps, on this deployment (Docker or systemd), in any AWS account.
#   bash deploy/hosts.sh list
#   bash deploy/hosts.sh add <name> <public-ip> [ssh-user=ubuntu] [key-file-name]   key-file-name: a file you put in deploy/docker/ssh/ (Docker)
#                                                                                   or a full path on this host (systemd); default id_ed25519
#   bash deploy/hosts.sh remove <name>
# The server restarts afterwards. The key must already let you ssh to that host (EC2 key pair of THAT account/instance).
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
cmd="${1:-list}"; name="${2:-}"; ip="${3:-}"; user="${4:-ubuntu}"; key="${5:-id_ed25519}"
if $SUDO docker ps --format '{{.Names}}' 2>/dev/null | grep -qx mapper-server; then
  run() { $SUDO docker exec mapper-server node /app/run/scripts/hosts.mjs "$@"; }
  KEYPATH="/root/.ssh/${key##*/}"; restart() { $SUDO docker restart mapper-server >/dev/null; }
  [ "$cmd" = add ] && [ ! -f "$APP_DIR/deploy/docker/ssh/${key##*/}" ] && echo "note: put the key at deploy/docker/ssh/${key##*/} (chmod 644) before the host can be reached"
else
  run() { (cd "$APP_DIR" && node run/scripts/hosts.mjs "$@"); }
  KEYPATH="$key"; restart() { $SUDO systemctl restart mapper; }
fi
case "$cmd" in
  list) run ;;
  add)  [ -n "$name" ] && [ -n "$ip" ] || { echo "usage: add <name> <public-ip> [user] [key]"; exit 2; }
        run set "$name" "$ip"; run key "$name" "$KEYPATH"
        [ "$user" != ubuntu ] && echo "note: user $user - set it in the dashboard (Edit project); the CLI defaults to ubuntu"
        restart ;;
  remove) run remove "$name"; restart ;;
  *) echo "unknown command $cmd"; exit 2 ;;
esac

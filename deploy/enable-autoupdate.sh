#!/usr/bin/env bash
# Installs the systemd timer that keeps this server on the latest main. Called by install.sh and setup-git.sh.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
RUN_USER="${SUDO_USER:-$USER}"; HOME_DIR="$(getent passwd "$RUN_USER" | cut -d: -f6)"
sed -e "s#__APP_DIR__#${APP_DIR}#g" -e "s#__USER__#${RUN_USER}#g" -e "s#__HOME__#${HOME_DIR}#g" "$APP_DIR/deploy/mapper-autoupdate.service" | $SUDO tee /etc/systemd/system/mapper-autoupdate.service >/dev/null
$SUDO cp "$APP_DIR/deploy/mapper-autoupdate.timer" /etc/systemd/system/mapper-autoupdate.timer
$SUDO systemctl daemon-reload
$SUDO systemctl enable --now mapper-autoupdate.timer
echo "auto-update on: $(systemctl list-timers mapper-autoupdate.timer --no-pager 2>/dev/null | sed -n 2p)"

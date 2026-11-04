#!/usr/bin/env bash
# Run ONCE on the server: turns ~/microservice-mapper into a git checkout, so every later update is just
#       bash deploy/update.sh
# The repo is private, so the server needs read access. Two ways (pick one):
#   A) GITHUB_TOKEN=<fine-grained token with read-only "Contents" on this repo>  bash deploy/setup-git.sh
#   B) bash deploy/setup-git.sh          (makes a read-only deploy key; add the printed key in GitHub -> repo Settings -> Deploy keys)
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
REPO="royson-salis-18/microservice-mapper"; BRANCH="${MAPPER_BRANCH:-main}"
cd "$APP_DIR"
if [ -n "${GITHUB_TOKEN:-}" ]; then
  umask 077; printf '%s' "$GITHUB_TOKEN" > "$TOKEN_FILE"; chmod 600 "$TOKEN_FILE"   # never put in .git/config or the command line history of later runs
  URL="https://github.com/${REPO}.git"
else
  KEY="$HOME/.ssh/mapper_deploy_key"; mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C "mapper-server-deploy" -f "$KEY"
  grep -q "Host github-mapper" "$HOME/.ssh/config" 2>/dev/null || cat >> "$HOME/.ssh/config" <<CFG
Host github-mapper
  HostName github.com
  User git
  IdentityFile $KEY
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
CFG
  chmod 600 "$HOME/.ssh/config"
  if ! ssh -o BatchMode=yes -T git@github-mapper 2>&1 | grep -qi "successfully authenticated"; then
    echo; echo "Add this key in GitHub: repo -> Settings -> Deploy keys -> Add deploy key (leave 'write access' OFF):"; echo
    cat "$KEY.pub"; echo
    read -r -p "Press Enter after you have added it... " _
  fi
  URL="git@github-mapper:${REPO}.git"
fi
[ -d .git ] || git init -q -b "$BRANCH"
git remote remove origin 2>/dev/null || true
git remote add origin "$URL"
sync_to_origin "$BRANCH"
bash "$APP_DIR/deploy/enable-autoupdate.sh"
echo; echo "Done. The server now checks GitHub every 10 minutes and after every boot, and updates itself when main has changed."
echo "Manual update any time:  cd ~/microservice-mapper && bash deploy/update.sh"

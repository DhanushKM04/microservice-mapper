#!/usr/bin/env bash
# Runs by itself (systemd timer): at boot and every 10 minutes. If GitHub's main is newer than what runs here, update; otherwise do nothing.
# Needs read access to the repo once: GITHUB_TOKEN=... bash deploy/setup-git.sh   (stored in ~/.mapper-github-token, mode 600).
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
BRANCH="${MAPPER_BRANCH:-main}"; REPO_URL="https://github.com/royson-salis-18/microservice-mapper.git"
STATE="$HOME/.mapper-autoupdate"; mkdir -p "$STATE"
exec 9>"$STATE/lock"; flock -n 9 || { echo "another update is running"; exit 0; }
log() { echo "$(date -u +%FT%TZ) $*"; }
cd "$APP_DIR"
if [ ! -d .git ]; then
  [ -s "$TOKEN_FILE" ] || { log "no git checkout and no token: run  GITHUB_TOKEN=... bash deploy/setup-git.sh  once"; exit 0; }
  git init -q -b "$BRANCH"; git remote add origin "${MAPPER_REPO_URL:-$REPO_URL}" 2>/dev/null || true
fi
git remote get-url origin >/dev/null 2>&1 || git remote add origin "${MAPPER_REPO_URL:-$REPO_URL}"
if ! git_a fetch -q --depth 1 origin "$BRANCH" 2>"$STATE/fetch.err"; then log "cannot reach GitHub ($(tail -1 "$STATE/fetch.err")); will retry"; exit 0; fi
remote="$(git rev-parse FETCH_HEAD)"
{ [ "$(cat "$STATE/last-ok" 2>/dev/null)" = "$remote" ] || [ "$(cat "$APP_DIR/VERSION" 2>/dev/null)" = "$remote" ]; } && { log "up to date ($remote)"; exit 0; }
[ "$(cat "$STATE/last-failed" 2>/dev/null)" = "$remote" ] && { log "skipping $remote: it failed before; waiting for a newer commit"; exit 0; }
log "updating to $remote"
free_disk && sync_to_origin "$BRANCH" && eval "${MAPPER_UPDATE_CMD:-bash deploy/install.sh && bash deploy/check.sh}"
rc=$?
if [ $rc -eq 0 ]; then echo "$remote" > "$STATE/last-ok"; rm -f "$STATE/last-failed"; log "updated and healthy"
else echo "$remote" > "$STATE/last-failed"; log "UPDATE FAILED for $remote (exit $rc); see the lines above"; fi
exit $rc

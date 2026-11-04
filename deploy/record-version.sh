#!/usr/bin/env bash
# Keeps the internal map  version number -> commit  on this server (server/data/version-history.log), one line per deploy:
#   <number> <full commit> <time>
# The dashboard shows the number; the commit behind it is in this log and at /api/version/history.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$APP_DIR/VERSION.json" ] || exit 0
number="$(node -p "require('$APP_DIR/VERSION.json').number")"; sha="$(tr -d '[:space:]' < "$APP_DIR/VERSION")"
log="$APP_DIR/server/data/version-history.log"; mkdir -p "$(dirname "$log")"
grep -q " $sha " "$log" 2>/dev/null || echo "$number $sha $(date -u +%FT%TZ)" >> "$log"

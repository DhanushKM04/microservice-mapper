#!/usr/bin/env bash
# Writes the version this server is running:
#   VERSION       the full commit (what CI and the auto-updater compare with git)
#   VERSION.json  the number people see, e.g. 1.0.272  =  <major.minor from package.json> . <number of commits up to this one>
# usage: stamp-version.sh <commit> [commit-count]      (the count is read from git when not given)
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sha="${1:?commit required}"; count="${2:-}"
[ -n "$count" ] || count="$(git -C "$APP_DIR" rev-list --count "$sha" 2>/dev/null || echo 0)"
mm="$(node -p "require('$APP_DIR/package.json').version.split('.').slice(0,2).join('.')" 2>/dev/null || echo 1.0)"
printf '%s\n' "$sha" > "$APP_DIR/VERSION"
printf '{"number":"%s.%s","sha":"%s"}\n' "$mm" "$count" "$sha" > "$APP_DIR/VERSION.json"
echo "version $mm.$count = $sha"

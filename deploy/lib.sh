# Shared helpers for the deploy scripts (sourced, not run).
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
# Folders the running mapper never reads; left out of the server checkout to save disk.
SPARSE=(/'*' '!/docs' '!/report' '!/paper' '!/wiki' '!/unused' '!/v2' '!/graphs' '!/test-subjects' '!/run/recorded-runs')

free_disk() {   # make room before a build, and refuse to build on a full disk
  $SUDO apt-get clean >/dev/null 2>&1 || true
  $SUDO journalctl --vacuum-size=50M >/dev/null 2>&1 || true
  npm cache clean --force >/dev/null 2>&1 || true
  local avail; avail=$(df -Pm "$APP_DIR" | awk 'NR==2 {print $4}')
  echo "disk: ${avail} MB free"
  if [ "$avail" -lt 400 ]; then
    echo "ERROR: under 400 MB free. Enlarge the EBS volume (EC2 -> Volumes -> Modify volume -> 20 GB), then:"
    echo "       sudo growpart /dev/nvme0n1 1 && sudo resize2fs /dev/nvme0n1p1"
    return 1
  fi
}

# server/data (hosts, history) is tracked in git for the team; on a server it holds THIS server's hosts, so never let a pull replace it.
save_data()    { rm -rf /tmp/mapper-data-backup; [ -d "$APP_DIR/server/data" ] && cp -a "$APP_DIR/server/data" /tmp/mapper-data-backup || true; }
restore_data() { [ -d /tmp/mapper-data-backup ] && { rm -rf "$APP_DIR/server/data"; cp -a /tmp/mapper-data-backup "$APP_DIR/server/data"; } || true; }

sync_to_origin() {  # $1 = branch; shallow, sparse, keeps untracked files (node_modules, .venv, client/dist) and server/data
  local branch="${1:-main}"
  cd "$APP_DIR"
  save_data
  git sparse-checkout init --no-cone >/dev/null 2>&1 || true
  git sparse-checkout set --no-cone "${SPARSE[@]}"
  # All commits but no file contents (a few MB): the commit count gives the version number, and files are fetched only when checked out.
  [ -f .git/shallow ] && git_a fetch -q --unshallow --filter=blob:none origin "$branch" || git_a fetch -q --filter=blob:none origin "$branch"
  git_a checkout -q -f -B "$branch" "origin/$branch" 2>/dev/null || git_a checkout -q -f -B "$branch" FETCH_HEAD
  git_a reset -q --hard "origin/$branch" 2>/dev/null || git_a reset -q --hard FETCH_HEAD
  restore_data
  bash "$APP_DIR/deploy/stamp-version.sh" "$(git rev-parse HEAD)"
  echo "now at: $(git log --oneline -1)"
}

# Read access to the private repo for unattended updates: a token file (set by setup-git.sh), or a deploy key (ssh remote).
TOKEN_FILE="${MAPPER_TOKEN_FILE:-$HOME/.mapper-github-token}"
git_auth() {   # prints git -c options that authenticate https://github.com without storing the token in .git/config
  if [ -s "$TOKEN_FILE" ]; then
    printf -- '-c\nhttp.https://github.com/.extraheader=AUTHORIZATION: basic %s\n' "$(printf 'x-access-token:%s' "$(cat "$TOKEN_FILE")" | base64 -w0)"
  fi
}
git_a() { local a=(); while IFS= read -r l; do [ -n "$l" ] && a+=("$l"); done < <(git_auth); git "${a[@]}" "$@"; }

#!/usr/bin/env bash
# One command to update the deployed mapper:   bash deploy/update.sh
# (set MAPPER_PASSWORD=... to change the sign-in password; MAPPER_BRANCH=... for another branch)
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$APP_DIR"
[ -d .git ] || { echo "This folder is not a git checkout yet. Run once:  bash deploy/setup-git.sh"; exit 1; }
free_disk
sync_to_origin "${MAPPER_BRANCH:-main}"
bash deploy/install.sh
bash deploy/check.sh

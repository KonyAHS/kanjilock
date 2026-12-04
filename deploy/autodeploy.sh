#!/usr/bin/env bash
# Pull-based auto-deploy: rebuilds the container when origin has new commits.
# Run from cron, e.g.  */2 * * * * /path/to/kanjilock/deploy/autodeploy.sh
# Logs to deploy/autodeploy.log (only fetch failures and actual deploys).
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(dirname "$DIR")"
BRANCH="${DEPLOY_BRANCH:-master}"
LOG="$DIR/autodeploy.log"
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"

exec 9>"$DIR/.autodeploy.lock"
flock -n 9 || exit 0

log() { echo "$(date -u '+%F %T') $*" >>"$LOG"; }

cd "$REPO"
if ! out=$(timeout 60 git fetch -q origin "$BRANCH" 2>&1); then
  log "fetch failed: $out"
  exit 1
fi

local_rev=$(git rev-parse HEAD)
remote_rev=$(git rev-parse "origin/$BRANCH")
[ "$local_rev" = "$remote_rev" ] && [ "${1:-}" != "--force" ] && exit 0

log "deploying ${local_rev:0:7} -> ${remote_rev:0:7}"
if ! git merge -q --ff-only "origin/$BRANCH" >>"$LOG" 2>&1; then
  log "fast-forward failed (local changes or diverged history); not deploying"
  exit 1
fi

cd "$DIR"
if docker compose up -d --build >>"$LOG" 2>&1; then
  docker image prune -f >/dev/null 2>&1 || true
  log "deployed $(git rev-parse --short HEAD)"
else
  log "docker compose failed"
  exit 1
fi

#!/usr/bin/env bash
# Put an earlier hogwarts image back in production. It is already in Cloudflare's registry, so this needs no build, no
# Docker and almost no disk: it works on the night the Mac is full.
#
#   scripts/rollback-cloudflare.sh live                         the image that is live now (repository@digest)
#   scripts/rollback-cloudflare.sh to <image> [ref] [--dry-run] make <image> live
#
# <image>  a tag (the first 8 characters of the Worker version that shipped it) or the repository@digest that `live` prints.
#          Save `live` BEFORE a deploy: that is the way back.
# [ref]    the commit whose Worker code (cf/, wrangler.jsonc) goes with it; default HEAD. Secrets and the database are not
#          touched: a migration is never undone by this.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
HEALTH=${HEALTH_URL:-https://balqalam.com/api/health}
APP=hogwarts-hogwartscontainer
# Not `pnpm exec`: it checks the lockfile first and refuses to run when that is stale. The way back may not depend on it.
wrangler() { "$ROOT/node_modules/.bin/wrangler" "$@"; }

app_field() { # $1 = a jq filter over the container application
  local id
  id=$(wrangler containers list --json | jq -r --arg n "$APP" '.[] | select(.name == $n) | .id')
  [[ -n "$id" ]] || { echo "ABORT: no container application named $APP" >&2; return 1; }
  wrangler containers info "$id" | jq -r "$1"
}

live() { app_field '.configuration.image'; }

to() {
  local image=$1 ref=${2:-HEAD} dry=${3:-} now repo
  now=$(live)
  [[ "$now" == registry.cloudflare.com/*/"$APP"* ]] || { echo "ABORT: cannot read the live image (got: $now)"; exit 1; }
  repo=${now%%@*}; repo=${repo%:*}
  if [[ "$image" =~ ^[0-9a-f]{8}$ ]]; then
    wrangler containers images list | awk -v n="$APP" -v t="$image" '$1 == n && $2 == t { f = 1 } END { exit !f }' \
      || { echo "ABORT: $APP has no image $image in the registry"; exit 1; }
    image="$repo:$image"
  fi
  [[ "$image" == "$repo":* || "$image" == "$repo"@sha256:* ]] || { echo "ABORT: $image is not an image of $repo"; exit 1; }
  git rev-parse --verify --quiet "$ref^{commit}" >/dev/null || { echo "ABORT: no commit $ref"; exit 1; }

  local dir; dir=$(mktemp -d -t hogwarts-rollback)
  git archive "$ref" -- cf wrangler.jsonc package.json | tar -x -C "$dir"
  ln -s "$ROOT/node_modules" "$dir/node_modules"
  node - "$dir/wrangler.jsonc" "$image" <<'JS'
const fs = require("fs"), [file, image] = process.argv.slice(2)
const text = fs.readFileSync(file, "utf8"), next = text.replace(/("image"\s*:\s*)"[^"]*"/, (_, k) => k + JSON.stringify(image))
if (next === text) { console.error("ABORT: no image line in wrangler.jsonc"); process.exit(1) }
fs.writeFileSync(file, next)
JS
  echo "==> live now : $now"
  echo "==> going to : $image (Worker code from $(git rev-parse --short "$ref"))"
  cd "$dir"
  if [[ "$dry" == "--dry-run" ]]; then
    wrangler deploy --dry-run
    echo "==> dry run: nothing changed"
    return
  fi
  local began=$SECONDS
  wrangler deploy --containers-rollout=immediate
  cd "$ROOT"

  # `wrangler deploy` returns when the rollout STARTS. It is done when nothing is rolling and a process younger than this
  # script answers: the old container's uptime is hours.
  echo "==> waiting for the new container"
  local up
  for _ in $(seq 1 60); do
    sleep 10
    up=$(curl -s --max-time 10 "$HEALTH" | jq -r 'select(.status == "healthy") | .uptime | floor' 2>/dev/null || true)
    if [[ "$up" =~ ^[0-9]+$ ]] && (( up <= SECONDS - began + 30 )) && [[ "$(app_field '.active_rollout_id')" == null ]]; then
      echo "==> live: $(live), healthy, up ${up}s"
      return
    fi
  done
  echo "FAILED: no healthy new container after 10 minutes"
  exit 1
}

case "${1:-}" in
  live) live ;;
  to)
    image=${2:?which image}; shift 2
    ref=HEAD; dry=
    for a in "$@"; do if [[ "$a" == "--dry-run" ]]; then dry=$a; else ref=$a; fi; done
    to "$image" "$ref" "$dry" ;;
  *) echo "usage: scripts/rollback-cloudflare.sh live | to <image> [ref] [--dry-run]"; exit 2 ;;
esac

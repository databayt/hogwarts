#!/usr/bin/env bash
# hogwarts → Cloudflare Containers. Builds the Next standalone server on the Mac,
# wraps it in a COPY-only linux/amd64 image, smokes it locally, deploys it behind
# the Worker in cf/worker.js. Nothing here touches vercel.json, .vercel/, DNS or
# scripts/deploy-hobby.sh; Vercel stays a working fallback until DNS is flipped.
#
#   scripts/deploy-cloudflare.sh <env-file> build|smoke|deploy|all
#
# <env-file>  a dotenv with the PRODUCTION values (vercel env pull …). Used verbatim:
#             NEXT_PUBLIC_* are inlined by next build; non-secret vars are baked into
#             the image as env.json; secrets go to the Worker via scripts/cf-secrets.sh.
# build       export the source, install (Prisma engines incl. debian x86-64 come from the schema), next build
#             (standalone, NO prebuild — the hobby lane never ran it either, and with a
#             prod DATABASE_URL it would write to prod at build time), assemble the image dir
# smoke       docker build (linux/amd64) + run on :3300 with SMOKE_DATABASE_URL, curl it, stop
# deploy      wrangler deploy from the build dir (builds + pushes the image, needs Workers Paid)
#
# CF_SOURCE=<ref>|head|worktree  what to build (default head). Pin to the commit the
#             live site runs for a like-for-like cutover.
# CF_OVERLAY="a b c"             working-tree files copied over the export.
# CF_BUILD_DIR, CF_HEAP_MB (3072), NEXT_BUILD_CPUS (2): 9 workers + 8 GB and 4 + 4 GB
#             both got killed for memory on this 16 GB machine with other sessions resident.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=${1:?dotenv with production values}; MODE=${2:-all}
ENV_FILE=$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")
BUILD_DIR=${CF_BUILD_DIR:-${TMPDIR:-/tmp}/hogwarts-cf-build}
IMAGE=hogwarts-cf:local

build() {
  local SOURCE=${CF_SOURCE:-head} COMMIT
  # Shown by /api/health and on every user report, so "which code is live" has an answer. "-dirty" means more than that commit.
  if [[ "$SOURCE" == "worktree" || "$SOURCE" == "head" ]]; then COMMIT=$(git rev-parse --short=9 HEAD); else COMMIT=$(git rev-parse --short=9 "$SOURCE"); fi
  if [[ "$SOURCE" == "worktree" || -n "${CF_OVERLAY:-}" ]]; then COMMIT="$COMMIT-dirty"; fi
  rm -rf "$BUILD_DIR"; mkdir -p "$BUILD_DIR"
  if [[ "$SOURCE" == "worktree" ]]; then
    echo "==> copying the WORKING TREE ($(git rev-parse --short HEAD) + uncommitted changes) to $BUILD_DIR"
    rsync -a --exclude node_modules --exclude .next --exclude .open-next --exclude .vercel \
      --exclude .git --exclude coverage --exclude playwright-report --exclude test-results ./ "$BUILD_DIR/" \
      || { rc=$?; [[ $rc == 23 || $rc == 24 ]] && echo "    (rsync $rc: files changed under us — another session is editing; continuing)" || exit $rc; }
  else
    local REF=$SOURCE; [[ "$REF" == "head" ]] && REF=HEAD
    echo "==> exporting $REF ($(git rev-parse --short "$REF")) to $BUILD_DIR"
    git archive "$REF" | tar -x -C "$BUILD_DIR"
    for f in ${CF_OVERLAY:-}; do mkdir -p "$BUILD_DIR/$(dirname "$f")"; cp -R "$f" "$BUILD_DIR/$f"; echo "    overlay: $f"; done
  fi
  # prisma.config.ts loads .env, and next build fills every name production
  # leaves unset from it — so a dev endpoint set only locally got inlined into
  # the client bundle (NEXT_PUBLIC_SOCKET_URL=http://localhost:3001 had every
  # prod dashboard dialing the visitor's own machine). Drop local-only values
  # that point at this machine; names production defines are overridden anyway.
  awk 'NR==FNR { if (match($0, /^[A-Za-z_][A-Za-z0-9_]*=/)) prod[substr($0, 1, RLENGTH-1)]=1; next }
       match($0, /^[A-Za-z_][A-Za-z0-9_]*=/) { k=substr($0, 1, RLENGTH-1)
         if (!(k in prod) && $0 ~ /localhost|127\.0\.0\.1/) { print "    .env: dropped local-only " k > "/dev/stderr"; next } }
       { print }' "$ENV_FILE" .env > "$BUILD_DIR/.env"
  cd "$BUILD_DIR"

  echo "==> installing for darwin + linux/x64 (sharp, swc binaries for the image)"
  node -e '
    const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8"));
    const settings={...(p.pnpm||{}),supportedArchitectures:{os:["current","linux"],cpu:["current","x64"],libc:["current","glibc"]}};
    // pnpm 11+ no longer reads "pnpm" in package.json: the install refused the lockfile, and would have left the linux
    // binaries out of the image. Both places are written (JSON is YAML), so either pnpm gets them.
    // The version is pinned too, and pnpm switches itself to it: 12 ends the install with an error over build scripts that
    // 10 only skips, and no image was ever built with it. Raise it here, after one build and smoke run.
    p.packageManager="pnpm@10.24.0";
    p.pnpm=settings;fs.writeFileSync("package.json",JSON.stringify(p,null,2)+"\n");
    fs.writeFileSync("pnpm-workspace.yaml",JSON.stringify({packages:["."],...settings},null,2)+"\n")'
  pnpm install --frozen-lockfile --prefer-offline --silent
  node scripts/fetch-thmanyah.mjs                 # woff2 are gitignored, fetch-only license

  echo "==> prisma engines generated by install (schema binaryTargets incl. debian-openssl-3.0.x for the image)"
  find node_modules/.pnpm -path "*/.prisma/client/libquery_engine*" -maxdepth 6 | sed -E 's#.*/##; s/^/    engine: /'

  echo "==> next build (standalone) with $ENV_FILE"
  export NEXT_PUBLIC_BUILD_COMMIT=$COMMIT
  export CF_CONTAINER=1 NODE_OPTIONS="--max-old-space-size=${CF_HEAP_MB:-3072}" NEXT_TELEMETRY_DISABLED=1 NEXT_BUILD_CPUS=${NEXT_BUILD_CPUS:-2}
  node cf/env-split.mjs "$ENV_FILE" run -- pnpm exec next build
  [[ -f .next/standalone/server.js ]] || { echo "ABORT: .next/standalone/server.js missing"; exit 1; }
  # next build copies .env into the standalone output, and next start loads it
  # for every name the runtime leaves unset — so the Mac's local secrets shipped
  # in the image and silently stood in for missing Worker secrets (the LiveKit
  # keys ran that way for weeks). Runtime env is env.json + Worker secrets only.
  rm -f .next/standalone/.env .next/standalone/.env.*

  echo "==> assembling: baked non-secret config, sharp + prisma checks"
  node cf/env-split.mjs "$ENV_FILE" config > .next/standalone/env.json
  echo "    env.json: $(node -e 'console.log(Object.keys(require("./.next/standalone/env.json")).length)') config vars; $(node cf/env-split.mjs "$ENV_FILE" secrets | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(Object.keys(JSON.parse(s)).length))') secrets stay with the Worker"
  ls -d .next/standalone/node_modules/.pnpm/@img+sharp-linux-x64* >/dev/null 2>&1 && echo "    sharp linux-x64: ok" || { echo "ABORT: sharp linux-x64 not in standalone output: no image would load"; exit 1; }
  find .next/standalone -name "libquery_engine-debian-openssl-3.0.x.so.node" | head -1 | grep -q . && echo "    prisma debian engine: ok" || { echo "ABORT: prisma debian engine not in standalone output: no query would run"; exit 1; }
  du -sh .next/standalone .next/static public | sed 's/^/    /'

  # Performance gate: what this build makes a phone download before it can
  # hydrate, per tracked route, against performance/baseline.json. Static
  # analysis of .next — seconds, no server. A regression is printed loudly and
  # the build is kept (a 12-minute build is not thrown away by a byte count);
  # PERF_GATE=strict makes it abort. Guide: performance/README.md.
  if [[ -f performance/scripts/bundle-report.mjs ]]; then
    echo "==> performance gate (initial JS per route vs performance/baseline.json)"
    if node performance/scripts/bundle-report.mjs --next-dir .next --out performance/reports/latest >/dev/null \
      && node performance/scripts/report.mjs --run performance/reports/latest --check | sed 's/^/    /'; then
      echo "    performance gate: ok"
    else
      echo "    PERFORMANCE REGRESSION — see $BUILD_DIR/performance/reports/latest/REPORT.md"
      # an `if`, not `[[ ]] &&`: as the build's last command a false test made warn mode exit 1
      if [[ "${PERF_GATE:-warn}" == "strict" ]]; then echo "ABORT: PERF_GATE=strict"; exit 1; fi
    fi
  fi
}

smoke() {
  cd "$BUILD_DIR"
  echo "==> docker build (linux/amd64, COPY-only)"
  docker build --platform linux/amd64 -t "$IMAGE" . 2>&1 | tail -3
  local DENV; DENV=$(mktemp -t hogwarts-smoke.XXXXXX); trap 'rm -f "$DENV"' RETURN
  node cf/env-split.mjs "$ENV_FILE" docker > "$DENV"
  [[ -n "${SMOKE_DATABASE_URL:-}" ]] && printf 'DATABASE_URL=%s\nDIRECT_URL=%s\n' "$SMOKE_DATABASE_URL" "$SMOKE_DATABASE_URL" >> "$DENV"
  # Never start the embedded WhatsApp bridge in the smoke run: a second live
  # Evolution on the same database would fight production for the session.
  printf 'EVOLUTION_EMBEDDED=0\n' >> "$DENV"
  docker rm -f hogwarts-cf-smoke >/dev/null 2>&1 || true
  echo "==> docker run :3300 (DATABASE_URL host: $(grep -E '^DATABASE_URL=' "$DENV" | tail -1 | sed -E 's#.*@([^/:]+).*#\1#'))"
  docker run -d --rm --name hogwarts-cf-smoke --platform linux/amd64 -p 3300:3000 --env-file "$DENV" "$IMAGE" >/dev/null
  for i in $(seq 1 90); do curl -sf -o /dev/null http://localhost:3300/api/health && break; sleep 2; done
  echo "    boot: ${i}×2s"
  for p in /api/health /en /ar /en/login /en/pricing "/en/s/demo/dashboard" /en/docs; do
    printf "    %-22s %s\n" "$p" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url} %{time_total}s' "http://localhost:3300$p")"
  done
  printf "    %-22s %s\n" "host demo.balqalam.com" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -H 'Host: demo.balqalam.com' http://localhost:3300/dashboard)"
  echo "==> container log tail"; docker logs --tail 15 hogwarts-cf-smoke 2>&1 | sed 's/^/    /'
  docker stop hogwarts-cf-smoke >/dev/null
}

deploy() {
  cd "$BUILD_DIR"
  echo "==> wrangler deploy (builds + pushes the image; needs Workers Paid)"
  # not `pnpm exec`: it may check the install first, and a refusal here comes when the release already counts as sent
  node_modules/.bin/wrangler deploy
}

case "$MODE" in
  build) build ;;
  smoke) smoke ;;
  deploy) deploy ;;
  all) build; smoke; deploy ;;
  *) echo "mode must be build|smoke|deploy|all"; exit 2 ;;
esac
echo "==> done ($MODE)"

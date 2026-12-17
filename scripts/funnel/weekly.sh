#!/usr/bin/env bash
# The weekly sales loop — measure, learn, propose ONE wave, ask ONE yes.
#
#   pnpm crm:funnel-weekly              run it
#   pnpm crm:funnel-weekly --dry-run    print every step, run nothing that writes
#
#   gates → metrics → learn (diagnosis; --propose stays gated by MIN_SAMPLE)
#         → next-wave --propose → ONE issue "Wave <wave> proposal — approve?"
#
# It NEVER sends: the wave is approved by a person
# (`next-wave --approve <wave> --by <login>`) and only then can tick --apply send.
set -u
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO" || exit 1
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
TSX="pnpm exec tsx"
[ -x "$HOME/.cache/cf-build/pnpm10/pnpm" ] && export PATH="$HOME/.cache/cf-build/pnpm10:$PATH"

step() { echo; echo "▶ $*"; }
run() { if [ "$DRY" = 1 ]; then echo "  (dry-run) $*"; else "$@"; fi; }

step "gates";   run $TSX scripts/funnel/gates.ts
step "metrics"; run $TSX scripts/funnel/metrics.ts
step "learn";   run $TSX scripts/funnel/learn.ts --propose

# The clock (clock.ts) draws and sends on the standing policy: a weekly proposal would only
# hold ten schools back from it and ask for a yes nobody needs (hogwarts#613).
[ -f scripts/crm/.data/waves/policy.json ] && { echo; echo "the clock draws its own schools: no wave to propose"; exit 0; }

step "next-wave --propose"
if [ "$DRY" = 1 ]; then
  echo "  (dry-run) $TSX scripts/funnel/next-wave.ts   # plan only, no proposal file"
  $TSX scripts/funnel/next-wave.ts 2>&1 | tail -25
  exit 0
fi
OUT="$($TSX scripts/funnel/next-wave.ts --propose 2>&1)"; echo "$OUT" | tail -25
FILE="$(echo "$OUT" | sed -n 's/^→ \(.*\.proposal\.json\)$/\1/p' | tail -1)"
echo "$OUT" | grep -q "is already approved by" && { echo "the approved wave is still being sent — nothing new to approve"; exit 0; }
[ -z "$FILE" ] && { echo "no proposal written (queue empty?) — no issue filed"; exit 1; }
WAVE="$(basename "$FILE" .proposal.json)"

# Counts + ids only — this repo and its issues are public.
BODY="$(node -e '
const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
const by={};for(const r of p.rows){const k=r.lane+" "+r.segment+" "+r.variantId;by[k]=(by[k]||0)+1}
console.log("Wave "+p.wave+" — "+p.size+" recipients ("+p.lane+")\n");
console.log("Variants (body hash): "+p.variants.map(v=>v.id+" "+v.bodyHash.slice(0,8)).join(", ")+"\n");
console.log("Breakdown:\n"+Object.entries(by).map(([k,n])=>"- "+k+": "+n).join("\n")+"\n");
console.log("Recipient ids:\n"+p.rows.map(r=>r.companyId).join("\n")+"\n");
console.log("Review the exact texts: `pnpm crm:funnel-variant show <id>`.\nApprove: `pnpm crm:funnel-next-wave --approve "+p.wave+" --by <login>` (or in the Machine app).");
' "$FILE")"

node "$HOME/kun/scripts/issues/ensure.mjs" --repo hogwarts --dept sales --type ops \
  --key "wave-$WAVE-proposal" --title "Wave $WAVE proposal — approve?" --body "$BODY"

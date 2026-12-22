#!/usr/bin/env bash
# The funnel loop heartbeat — every 30 minutes, read back what the waves did.
#
#   bash scripts/funnel/loop.sh --tick        one pass (what launchd calls)
#   bash scripts/funnel/loop.sh --install     arm launchd (com.databayt.funnel-loop)
#   bash scripts/funnel/loop.sh --uninstall
#   bash scripts/funnel/loop.sh --status      armed? last stamps, today's log tail
#   bash scripts/funnel/loop.sh --pause       kill switch on
#   bash scripts/funnel/loop.sh --resume      kill switch off
#
# Every tick (0 tokens):   inbox --apply        replies, from both mailboxes → WARM / opt-out
#                          delivery --apply     Resend delivered / bounced
#                          receipts --apply     WhatsApp sales-line delivered / read / failed
#                          sync-chatbot --apply prod chatbot leads → Twenty WARM
#                          metrics              sales-metrics.json (funnel, stalls, pipeline)
# Once a day:              crm:funnel-gates     the census kun's funnel-yield diffs
# Friday ≥17:00, weekly:   learn --propose --post   one claude -p session (Max pool)
#
# Follow-ups:              tick --followups     touch 2 due, touch 3+ drafts, DORMANT sweep.
#                          DRY unless FUNNEL_AUTOSEND=1 is in the environment
#                          (launchd plist EnvironmentVariables, or the shell
#                          that runs --tick). Nothing auto-sends until the owner
#                          flips it; the cap is FUNNEL_DAILY_CAP (default 10).
#
# THE OPENER IS NEVER SENT HERE. A wave's touch 1 is `crm:funnel-tick … --apply`
# (a person, or the owner's flip); `crm:funnel-next-wave` prints the lines. Only
# an APPROVED wave's follow-ups can ever go, and only with FUNNEL_AUTOSEND=1.
set -u
# hogwarts needs pnpm 10: pnpm 12 refuses its package.json overrides, and every
# step then fails (2026-11-20 to 12-08).
[ -x "$HOME/.cache/cf-build/pnpm10/pnpm" ] && export PATH="$HOME/.cache/cf-build/pnpm10:$PATH"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
STATE="$REPO/scripts/crm/.data/funnel-loop"
LOG_DIR="$HOME/.claude/logs"
LOCK="$HOME/.claude/.funnel-loop.lock"
PAUSE="$STATE/.paused"
PLIST_LABEL="com.databayt.funnel-loop"
PLIST_PATH="$HOME/Library/LaunchAgents/$PLIST_LABEL.plist"
MODE="${1:---tick}"

mkdir -p "$STATE" "$LOG_DIR"
LOG_FILE="$LOG_DIR/funnel-loop-$(date +%F).log"
log() { echo "[$(date '+%H:%M:%S')] $*" >> "$LOG_FILE"; }

TODAY="$(date +%F)"
HOUR=$((10#$(date +%H)))
DOW="$(date +%u)"
WEEK="$(date +%G-W%V)"
done_stamp() { [ "$(cat "$STATE/$1.stamp" 2>/dev/null)" = "$2" ]; }
stamp() { echo "$2" > "$STATE/$1.stamp"; }

FAILED=0
run() {  # run <name> <cmd...> — logs, never aborts the tick; a failure makes the tick exit 1
    local name="$1"; shift
    log "▶ $name"
    ( cd "$REPO" && "$@" ) >> "$LOG_FILE" 2>&1
    local rc=$?
    log "◀ $name exit $rc"
    [ "$rc" = 0 ] || FAILED=1
    return $rc
}

render_plist() {
    cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$PLIST_LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>$REPO/scripts/funnel/loop.sh</string>
		<string>--tick</string>
	</array>
	<key>WorkingDirectory</key>
	<string>$REPO</string>
	<key>StartInterval</key>
	<integer>1800</integer>
	<key>RunAtLoad</key>
	<true/>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/.local/bin</string>
		<key>DISABLE_AUTOUPDATER</key>
		<string>1</string>
	</dict>
	<key>StandardOutPath</key>
	<string>$LOG_DIR/funnel-loop-launchd.out</string>
	<key>StandardErrorPath</key>
	<string>$LOG_DIR/funnel-loop-launchd.err</string>
</dict>
</plist>
PLIST
}

case "$MODE" in
  --install)
    render_plist > "$PLIST_PATH"
    launchctl bootout "gui/$(id -u)/$PLIST_LABEL" 2>/dev/null
    launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH" && echo "armed: $PLIST_LABEL (every 30 min)"
    exit 0 ;;
  --uninstall)
    launchctl bootout "gui/$(id -u)/$PLIST_LABEL" 2>/dev/null; rm -f "$PLIST_PATH"; echo "disarmed"; exit 0 ;;
  --pause)  touch "$PAUSE"; echo "funnel loop PAUSED ($PAUSE)"; exit 0 ;;
  --resume) rm -f "$PAUSE"; echo "funnel loop resumed"; exit 0 ;;
  --status)
    launchctl list | grep -q "$PLIST_LABEL" && echo "armed: $PLIST_LABEL" || echo "NOT armed"
    [ -f "$PAUSE" ] && echo "PAUSED"
    for s in "$STATE"/*.stamp; do [ -f "$s" ] && echo "  $(basename "$s" .stamp): $(cat "$s")"; done
    echo "--- $LOG_FILE"; tail -20 "$LOG_FILE" 2>/dev/null
    exit 0 ;;
esac

[ -f "$PAUSE" ] && { log "paused — skipping tick"; exit 0; }
if ! mkdir "$LOCK" 2>/dev/null; then
  # A lock older than 40 min is a crashed tick, not a running one.
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +40 2>/dev/null)" ]; then rm -rf "$LOCK"; mkdir "$LOCK"; else log "previous tick still running"; exit 0; fi
fi
trap 'rm -rf "$LOCK"' EXIT

# Twenty at its public address (the tunnel on :3100 drops and stops the reply reader) with the
# Keychain token; prod Neon for the chatbot sync. A locked Keychain (the
# session can be locked overnight) makes these empty — the steps then fail
# loudly in the log rather than pretend.
export TWENTY_API_URL="${TWENTY_API_URL:-https://crm-api.databayt.org}"
export TWENTY_API_KEY="$(security find-generic-password -s databayt-twenty -a hogwarts -w 2>/dev/null)"
PROD_DB="$(security find-generic-password -s cf-hogwarts-DATABASE_URL -w 2>/dev/null)"

if ! curl -s -m 10 -o /dev/null -w '%{http_code}' "$TWENTY_API_URL/healthz" | grep -q 200; then
  log "the CRM does not answer — nothing to write to; skipping tick"; exit 0
fi

# Hours: the inbox reads replies 07:00–23:00 — schools write in the day, and
# a reply that waits until morning loses nothing a night-time read would win.
if [ "$HOUR" -ge 7 ] && [ "$HOUR" -le 23 ]; then
  run inbox pnpm exec tsx scripts/funnel/inbox.ts --apply
  # Replies can land in a second mailbox (sales@ and the owner's, whichever is not the reply-to).
  ALSO_READ="$(sed -n 's/^FUNNEL_ALSO_READ=//p' "$REPO/.env" 2>/dev/null | tr -d '"\r ')"
  [ -n "$ALSO_READ" ] && run inbox-also pnpm exec tsx scripts/funnel/inbox.ts --mailbox="$ALSO_READ" --apply
fi
run delivery pnpm exec tsx scripts/funnel/delivery.ts --apply
# WhatsApp line receipts (delivered / read / failed); a no-op until a wave has gone through the line.
run receipts pnpm exec tsx scripts/funnel/receipts.ts --apply
[ -n "$PROD_DB" ] && run sync-chatbot env DATABASE_URL="$PROD_DB" pnpm exec tsx scripts/funnel/sync-chatbot.ts --apply

# Follow-up pass over every approved wave. Dry-run (plan only) by default; it
# sends touch-2 templates and writes drafts only when the owner sets
# FUNNEL_AUTOSEND=1. FUNNEL_SEND=off still wins over it.
FOLLOW_FLAGS=""
[ "${FUNNEL_AUTOSEND:-0}" = "1" ] && FOLLOW_FLAGS="--apply"
run followups pnpm exec tsx scripts/funnel/tick.ts --followups $FOLLOW_FLAGS

# Sales metrics: reads ledgers + Twenty, writes sales-metrics.json. 0 tokens.
run metrics pnpm exec tsx scripts/funnel/metrics.ts

if ! done_stamp gates "$TODAY" && [ "$HOUR" -ge 6 ]; then
  run gates env DATABASE_URL="$PROD_DB" pnpm exec tsx scripts/funnel/gates.ts && stamp gates "$TODAY"
fi

if [ "$DOW" = "5" ] && [ "$HOUR" -ge 17 ] && ! done_stamp learn "$WEEK"; then
  run learn pnpm exec tsx scripts/funnel/learn.ts --propose --post && stamp learn "$WEEK"
fi
exit "$FAILED"

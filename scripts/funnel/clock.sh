#!/usr/bin/env bash
# The outreach clock's launcher (hogwarts#613). launchd runs --tick every 3 minutes.
#
#   bash scripts/funnel/clock.sh --tick        one run: at most one WhatsApp opener and one email
#   bash scripts/funnel/clock.sh --dry         what it would do now; sends and writes nothing
#   bash scripts/funnel/clock.sh --clear-email  a person looked at what stopped the emails: go on
#   bash scripts/funnel/clock.sh --install     arm launchd (com.databayt.outreach-clock)
#   bash scripts/funnel/clock.sh --uninstall
#   bash scripts/funnel/clock.sh --status      armed? the last decision, today's log tail
#
# To stop sending: Pause in the Kun app (Sales → Outreach → Line), the WhatsApp switch
# on the outreach loop card, or `loop.sh --pause` on this Mac (it stops email too).
# Email alone: the email switch on the same loop card. WhatsApp alone, on this Mac:
# touch scripts/crm/.data/funnel-loop/.paused-whatsapp
set -u
[ -x "$HOME/.cache/cf-build/pnpm10/pnpm" ] && export PATH="$HOME/.cache/cf-build/pnpm10:$PATH"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LABEL="com.databayt.outreach-clock"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/.claude/logs/outreach-clock-$(date +%F).log"
STATUS="$HOME/.claude/state/sales/hogwarts/clock.json"
mkdir -p "$(dirname "$LOG")"
cd "$REPO" || exit 1

tick() {
  # The public address: the tunnel on :3100 dropped four times on 21 Dec and stopped the emails.
  export TWENTY_API_URL="${TWENTY_API_URL:-https://crm-api.databayt.org}"
  export TWENTY_API_KEY="$(security find-generic-password -s databayt-twenty -a hogwarts -w 2>/dev/null)"
  if ! curl -s -m 10 -o /dev/null -w '%{http_code}' "$TWENTY_API_URL/healthz" | grep -q 200; then
    echo "[$(date '+%F %T')] wait: the CRM does not answer"; return 0
  fi
  # node + tsx directly, not pnpm exec: tick.ts is spawned with the same loader.
  node --import tsx scripts/funnel/clock.ts "$@"; local wa=$?
  node --import tsx scripts/funnel/email-clock.ts "$@"; local em=$?
  [ "$wa" = 0 ] && [ "$em" = 0 ]
}

# Two computers share the work: the Node launcher takes the lease and syncs the files first.
if [ "${SALES_SHARED:-}" = 1 ] || grep -qE "^SALES_SHARED=[\"']?1" .env 2>/dev/null; then
  case "${1:---tick}" in --tick|--dry) exec node scripts/funnel/clock.mjs "${1:---tick}" ;; esac
fi

case "${1:---tick}" in
  --dry) tick --dry ;;
  --clear-email) node --import tsx scripts/funnel/email-clock.ts --clear ;;
  --tick)
    LOCK="$HOME/.claude/.outreach-clock.lock"
    if ! mkdir "$LOCK" 2>/dev/null; then
      # A run is under 6 minutes: an older lock is a crash or a power cut.
      [ -n "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ] || exit 0
      rm -rf "$LOCK"; mkdir "$LOCK" || exit 0
    fi
    trap 'rm -rf "$LOCK"' EXIT
    tick >> "$LOG" 2>&1 ;;
  --install)
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>$HOME/.claude/bin/job-run.sh</string><string>outreach-clock</string><string>--</string>
    <string>/bin/bash</string><string>$REPO/scripts/funnel/clock.sh</string><string>--tick</string>
  </array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>StartInterval</key><integer>180</integer>
  <key>RunAtLoad</key><true/>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/.local/bin</string>
  </dict>
  <key>StandardOutPath</key><string>$HOME/.claude/logs/outreach-clock-launchd.out</string>
  <key>StandardErrorPath</key><string>$HOME/.claude/logs/outreach-clock-launchd.err</string>
</dict></plist>
PLIST
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
    launchctl bootstrap "gui/$(id -u)" "$PLIST" && echo "armed: $LABEL (every 3 min)" ;;
  --uninstall) launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; rm -f "$PLIST"; echo "disarmed" ;;
  --status)
    launchctl list | grep -q "$LABEL" && echo "armed: $LABEL" || echo "NOT armed"
    cat "$STATUS" "${STATUS%/*}/email-clock.json" 2>/dev/null; echo "--- $LOG"; tail -15 "$LOG" 2>/dev/null ;;
  *) echo "usage: clock.sh --tick|--dry|--install|--uninstall|--status" >&2; exit 64 ;;
esac

#!/usr/bin/env bash
# The mail sorter's launcher (hogwarts#652). launchd runs --tick every 15 minutes.
# It labels what is in sales@ and hi@ and puts a suggested answer in Drafts. It sends nothing.
# After it, door-alert.ts posts one card per lead that waited over one working hour (hogwarts#662).
#
#   bash scripts/funnel/triage.sh --tick       one run
#   bash scripts/funnel/triage.sh --dry        what it would do; writes nothing
#   bash scripts/funnel/triage.sh --install    arm launchd (com.databayt.mail-triage)
#   bash scripts/funnel/triage.sh --uninstall
#   bash scripts/funnel/triage.sh --status
#
# To stop it: --uninstall, or `loop.sh --pause` on this Mac (it stops the emails too).
set -u
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LABEL="com.databayt.mail-triage"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/.claude/logs/mail-triage-$(date +%F).log"
mkdir -p "$(dirname "$LOG")"
cd "$REPO" || exit 1

run() {
  export TWENTY_API_URL="${TWENTY_API_URL:-https://crm-api.databayt.org}"
  export TWENTY_API_KEY="$(security find-generic-password -s databayt-twenty -a hogwarts -w 2>/dev/null)"
  node --import tsx scripts/funnel/triage.ts "$@"
}

case "${1:---tick}" in
  --dry) shift; run "$@" ;;
  --tick)
    [ -f scripts/crm/.data/funnel-loop/.paused ] && exit 0
    { echo "[$(date '+%F %T')]"; run --apply; node --import tsx scripts/funnel/door-alert.ts --apply; } >> "$LOG" 2>&1 ;;
  --install)
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>$HOME/.claude/bin/job-run.sh</string><string>mail-triage</string><string>--</string>
    <string>/bin/bash</string><string>$REPO/scripts/funnel/triage.sh</string><string>--tick</string>
  </array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>StartInterval</key><integer>900</integer>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/.local/bin</string>
  </dict>
  <key>StandardOutPath</key><string>$HOME/.claude/logs/mail-triage-launchd.out</string>
  <key>StandardErrorPath</key><string>$HOME/.claude/logs/mail-triage-launchd.err</string>
</dict></plist>
PLIST
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
    launchctl bootstrap "gui/$(id -u)" "$PLIST" && echo "armed: $LABEL (every 15 min)" ;;
  --uninstall) launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; rm -f "$PLIST"; echo "disarmed" ;;
  --status) launchctl list | grep -q "$LABEL" && echo "armed: $LABEL" || echo "NOT armed"; tail -8 "$LOG" 2>/dev/null ;;
  *) echo "usage: triage.sh --tick|--dry|--install|--uninstall|--status" >&2; exit 64 ;;
esac

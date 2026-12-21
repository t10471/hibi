#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RUNNER="$SCRIPT_DIR/run_stock_local.sh"
LOG_DIR="$HOME/Library/Logs"
mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"
chmod +x "$RUNNER"

install_agent() {
  local label="$1"
  local mode="$2"
  local market="$3"
  local calendar_xml="$4"
  local plist_path="$HOME/Library/LaunchAgents/${label}.plist"

  local market_args=""
  if [[ -n "$market" ]]; then
    market_args="    <string>--market</string>
    <string>${market}</string>"
  fi

  cat > "$plist_path" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>${RUNNER}</string>
    <string>--mode</string>
    <string>${mode}</string>
${market_args}
  </array>
  <key>StartCalendarInterval</key>
  <array>
${calendar_xml}
  </array>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/${label}.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/${label}.err.log</string>
</dict>
</plist>
EOF

  launchctl bootout "gui/$(id -u)/${label}" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$plist_path"
  echo "[OK] Installed and loaded ${plist_path}"
}

# Remove legacy combined daily agent if present
LEGACY_PLIST="$HOME/Library/LaunchAgents/com.hibi.stock-daily-local.plist"
if [[ -f "$LEGACY_PLIST" ]]; then
  launchctl bootout "gui/$(id -u)/com.hibi.stock-daily-local" >/dev/null 2>&1 || true
  rm -f "$LEGACY_PLIST"
  echo "[OK] Removed legacy com.hibi.stock-daily-local"
fi

# Mon-Fri 08:15 JST JP pre-market stock action check
JP_DAILY_CAL="    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>2</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>3</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>4</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>5</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>15</integer></dict>"

# Mon-Fri 22:00 JST US pre-market stock action check
US_DAILY_CAL="    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>
    <dict><key>Weekday</key><integer>2</integer><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>
    <dict><key>Weekday</key><integer>3</integer><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>
    <dict><key>Weekday</key><integer>4</integer><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>
    <dict><key>Weekday</key><integer>5</integer><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>"

# Monday 08:43 JST weekly discovery (with yfinance fact-check + self-critique pass)
WEEKLY_CAL="    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>43</integer></dict>"

install_agent "com.hibi.stock-daily-jp-local" "daily" "jp" "$JP_DAILY_CAL"
install_agent "com.hibi.stock-daily-us-local" "daily" "us" "$US_DAILY_CAL"
install_agent "com.hibi.stock-weekly-local" "weekly" "" "$WEEKLY_CAL"
echo "Logs: ${LOG_DIR}/com.hibi.stock-*-local.log"
echo "Note: To avoid duplicate runs with Cloud Functions, pause cloud automation in hibi (stock_settings/automation.enabled = false)."

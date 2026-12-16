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
  local calendar_xml="$3"
  local plist_path="$HOME/Library/LaunchAgents/${label}.plist"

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

# Mon-Fri 08:17 JST daily stock action check
DAILY_CAL="    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>17</integer></dict>
    <dict><key>Weekday</key><integer>2</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>17</integer></dict>
    <dict><key>Weekday</key><integer>3</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>17</integer></dict>
    <dict><key>Weekday</key><integer>4</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>17</integer></dict>
    <dict><key>Weekday</key><integer>5</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>17</integer></dict>"

# Monday 08:43 JST weekly discovery
WEEKLY_CAL="    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>43</integer></dict>"

install_agent "com.hibi.stock-daily-local" "daily" "$DAILY_CAL"
install_agent "com.hibi.stock-weekly-local" "weekly" "$WEEKLY_CAL"
echo "Logs: ${LOG_DIR}/com.hibi.stock-*-local.log"
echo "Note: To avoid duplicate runs with Cloud Functions, pause cloud automation in hibi (stock_settings/automation.enabled = false)."

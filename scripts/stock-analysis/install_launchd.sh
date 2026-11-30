#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RUNNER="$SCRIPT_DIR/run_youtube_local.sh"
LABEL="com.hibi.youtube-sync"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
LOG_DIR="$HOME/Library/Logs"

chmod +x "$RUNNER"
mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>${RUNNER}</string>
  </array>
  <key>StartCalendarInterval</key>
  <array>
    <!-- Daily 07:50 JST (after morning stock LIVE ~07:20, before 08:17 dailyStockAnalysis; also catches overnight uploads) -->
    <dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>50</integer></dict>
    <!-- Daily 20:30 JST (after evening stock LIVE ~18:45 and workout uploads ~19:30-20:00 JST) -->
    <dict><key>Hour</key><integer>20</integer><key>Minute</key><integer>30</integer></dict>
    <!-- Saturday 11:30 JST (after Saturday morning stock stream) -->
    <dict><key>Weekday</key><integer>6</integer><key>Hour</key><integer>11</integer><key>Minute</key><integer>30</integer></dict>
  </array>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/hibi-youtube-sync.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/hibi-youtube-sync.err.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/${LABEL}" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
echo "[OK] Installed and loaded ${PLIST_PATH}"
echo "Logs: ${LOG_DIR}/hibi-youtube-sync.log"

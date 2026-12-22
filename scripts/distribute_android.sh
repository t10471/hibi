#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

export PATH="$HOME/.local/share/mise/installs/node/24/bin:$HOME/.homebrew/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
if [[ -d "$HOME/.local/share/mise/installs/java/global" ]]; then
  export JAVA_HOME="$HOME/.local/share/mise/installs/java/global"
fi

SKIP_BUILD=0
RELEASE_NOTES=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --notes|-n)
      RELEASE_NOTES="${2:-}"
      shift 2
      ;;
    *)
      RELEASE_NOTES="$*"
      break
      ;;
  esac
done

GOOGLE_SERVICES_JSON="$REPO_ROOT/app/google-services.json"
APP_ID="${FIREBASE_ANDROID_APP_ID:-}"
if [[ -z "$APP_ID" && -f "$GOOGLE_SERVICES_JSON" ]]; then
  APP_ID="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["client"][0]["client_info"]["mobilesdk_app_id"])' "$GOOGLE_SERVICES_JSON")"
fi
if [[ -z "$APP_ID" ]]; then
  echo "[ERROR] Firebase Android App ID not found. Set FIREBASE_ANDROID_APP_ID or ensure app/google-services.json exists." >&2
  exit 1
fi

TESTERS_FILE="${HIBI_TESTERS_FILE:-$HOME/.config/hibi/app_distribution_testers.txt}"
if [[ -z "${HIBI_TESTER_EMAIL:-}" && ! -f "$TESTERS_FILE" ]]; then
  echo "[ERROR] Tester email not configured. Put your email in $TESTERS_FILE or set HIBI_TESTER_EMAIL." >&2
  exit 1
fi

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "[INFO] Building Android debug APK..."
  "$REPO_ROOT/gradlew" -p "$REPO_ROOT" assembleDebug
fi

APK_PATH="$REPO_ROOT/app/build/outputs/apk/debug/app-debug.apk"
if [[ ! -f "$APK_PATH" ]]; then
  echo "[ERROR] APK not found at $APK_PATH" >&2
  exit 1
fi

if [[ -z "$RELEASE_NOTES" ]]; then
  COMMIT_MSG="$(git -C "$REPO_ROOT" log -1 --pretty='%h %s' 2>/dev/null || echo 'debug build')"
  RELEASE_NOTES="$(date '+%Y-%m-%d %H:%M JST') | $COMMIT_MSG"
fi

echo "[INFO] Uploading APK to Firebase App Distribution..."
if [[ -n "${HIBI_TESTER_EMAIL:-}" ]]; then
  firebase appdistribution:distribute "$APK_PATH" \
    --app "$APP_ID" \
    --testers "$HIBI_TESTER_EMAIL" \
    --release-notes "$RELEASE_NOTES"
else
  firebase appdistribution:distribute "$APK_PATH" \
    --app "$APP_ID" \
    --testers-file "$TESTERS_FILE" \
    --release-notes "$RELEASE_NOTES"
fi

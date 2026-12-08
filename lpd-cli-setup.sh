#!/usr/bin/env bash
set -euo pipefail

ZIP_URL="https://laprueba.digital/mcp/download/lpd-autonomous-evidence-log-cli-0.1.0.zip"
BASE_DIR="${LPD_EVIDENCE_HOME:-$HOME/lpd-evidence}"
APP_DIR="$BASE_DIR/lpd-autonomous-evidence-log-cli"

say() { printf '%s\n' "$*"; }
err() { printf 'Error: %s\n' "$*" >&2; exit 1; }

ask() {
  local prompt="$1" default="${2:-}" answer
  if [ -n "$default" ]; then
    printf '%s [%s]: ' "$prompt" "$default" >&2
  else
    printf '%s: ' "$prompt" >&2
  fi
  IFS= read -r answer || answer=""
  printf '%s' "${answer:-$default}"
}

ask_secret() {
  local prompt="$1" answer
  printf '%s' "$prompt" >&2
  IFS= read -rs answer || answer=""
  printf '\n' >&2
  printf '%s' "$answer"
}

ask_yes_no() {
  local prompt="$1" default="${2:-n}" answer
  printf '%s [%s]: ' "$prompt" "$default" >&2
  IFS= read -r answer || answer=""
  answer="${answer:-$default}"
  case "$answer" in
    y|Y|yes|YES|s|S|si|SI) return 0 ;;
    *) return 1 ;;
  esac
}

expand_home() {
  case "$1" in
    "~") printf '%s' "$HOME" ;;
    "~/"*) printf '%s' "$HOME/${1#~/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

say "LPD Autonomous Evidence Log CLI setup"
say "Only hashes leave the machine. The log content stays local."
say ""
say "Before you start, get an LPD API key at:"
say "https://laprueba.digital/en/enterprise/"
say ""

command -v node >/dev/null 2>&1 || err "Node.js was not found. Install Node.js 20 or newer."
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
[ "$NODE_MAJOR" -ge 20 ] || err "Node.js 20 or newer is required. Found: $(node --version)."
command -v unzip >/dev/null 2>&1 || err "unzip was not found. Install unzip and try again."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/dist/agent.mjs" ]; then
  APP_DIR="$SCRIPT_DIR"
elif [ ! -f "$APP_DIR/dist/agent.mjs" ]; then
  say "Downloading the CLI..."
  mkdir -p "$BASE_DIR"
  ZIP="$BASE_DIR/lpd-autonomous-evidence-log-cli-0.1.0.zip"
  if command -v wget >/dev/null 2>&1; then
    wget -q -O "$ZIP" "$ZIP_URL" </dev/null
  elif command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "$ZIP" "$ZIP_URL" </dev/null
  else
    err "wget or curl is required to download the CLI."
  fi
  rm -rf "$APP_DIR"
  mkdir -p "$APP_DIR"
  unzip -oq "$ZIP" -d "$APP_DIR" </dev/null
  [ -f "$APP_DIR/dist/agent.mjs" ] || err "The downloaded ZIP did not contain dist/agent.mjs."
fi

say ""
say "Questions. Press Enter to accept the value in brackets."
say ""

while :; do
  LOG_FILE="$(ask "Log file to monitor" "${LPD_LOG_FILE:-}")"
  LOG_FILE="$(expand_home "$LOG_FILE")"
  if [ -n "$LOG_FILE" ] && [ -f "$LOG_FILE" ] && [ -r "$LOG_FILE" ]; then
    break
  fi
  say "File not found or not readable: ${LOG_FILE:-<empty>}"
done

DEFAULT_PROJECT="$(basename "$LOG_FILE")"
DEFAULT_PROJECT="${DEFAULT_PROJECT%.*}"
DEFAULT_PROJECT="$(printf '%s' "$DEFAULT_PROJECT" | tr -cs 'A-Za-z0-9._-' '-' | sed 's/^-//;s/-$//')"
[ -n "$DEFAULT_PROJECT" ] || DEFAULT_PROJECT="lpd-log"
PROJECT="$(ask "Project name" "$DEFAULT_PROJECT")"

DEFAULT_MONITOR="$(printf '%s' "$PROJECT" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9._-' '-' | sed 's/^-//;s/-$//')"
[ -n "$DEFAULT_MONITOR" ] || DEFAULT_MONITOR="lpd-log"
MONITOR="$(ask "Monitor name" "$DEFAULT_MONITOR")"

while :; do
  INTERVAL="$(ask "Interval in seconds (minimum 10)" "300")"
  case "$INTERVAL" in
    ''|*[!0-9]*) say "Enter a whole number."; continue ;;
  esac
  [ "$INTERVAL" -ge 10 ] && break
  say "The minimum is 10 seconds."
done

say ""
say "Seal mode:"
say "  1) Polygon blockchain"
say "  2) Qualified eIDAS timestamp"
while :; do
  MODE_CHOICE="$(ask "Choose 1 or 2" "1")"
  case "$MODE_CHOICE" in
    2) USE_EIDAS=1; break ;;
    1|'') USE_EIDAS=0; break ;;
    *) say "Choose 1 or 2." ;;
  esac
done

say ""
API_KEY="$(ask_secret "LPD API key (input hidden): ")"
while [ -z "$API_KEY" ]; do
  say "The API key is required."
  API_KEY="$(ask_secret "LPD API key (input hidden): ")"
done
case "$API_KEY" in
  lpd_*) ;;
  *) say "Warning: the key does not start with lpd_. Continuing." ;;
esac

CONFIG="$(ask "Config file" "$BASE_DIR/config.json")"
CONFIG="$(expand_home "$CONFIG")"
DATA_DIR="$(ask "Data directory" "$BASE_DIR/data")"
DATA_DIR="$(expand_home "$DATA_DIR")"
ENV_FILE="$(ask "Environment file (stores the API key)" "$BASE_DIR/env")"
ENV_FILE="$(expand_home "$ENV_FILE")"

if [ -e "$CONFIG" ] || [ -e "$ENV_FILE" ]; then
  if ! ask_yes_no "Config or env already exists. Overwrite it?" "n"; then
    err "Cancelled. Nothing was changed."
  fi
  [ -e "$CONFIG" ] && cp -p "$CONFIG" "$CONFIG.bak.$(date +%Y%m%d-%H%M%S)"
  [ -e "$ENV_FILE" ] && cp -p "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d-%H%M%S)"
fi

mkdir -p "$(dirname "$CONFIG")" "$(dirname "$ENV_FILE")" "$DATA_DIR"

umask 077
printf 'LPD_API_KEY=%s\n' "$API_KEY" > "$ENV_FILE"
chmod 600 "$ENV_FILE"
unset API_KEY

node - "$CONFIG" "$DATA_DIR" "$MONITOR" "$LOG_FILE" "$INTERVAL" "$PROJECT" "$USE_EIDAS" <<'NODE'
const fs = require('fs');
const [configPath, dataDir, name, source, interval, projectName, useEidas] = process.argv.slice(2);
const body = {
  dataDir,
  backend: {
    mode: 'mcp',
    mcpUrl: 'https://mcp-api.laprueba.digital/mcp',
    apiUrl: 'https://lpd-stamps.laprueba.digital',
    tokenEnv: 'LPD_API_KEY',
    timeoutMs: 60000,
  },
  monitors: [
    {
      name,
      source,
      intervalSeconds: Number(interval),
      batchBytes: 1048576,
      projectName,
      useEidas: useEidas === '1',
      enabled: true,
    },
  ],
};
fs.writeFileSync(configPath, JSON.stringify(body, null, 2) + '\n', { mode: 0o600 });
NODE
chmod 600 "$CONFIG"

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

say ""
say "Dry run, no credit used:"
node "$APP_DIR/dist/agent.mjs" once --config "$CONFIG" --monitor "$MONITOR" --dry-run

if ask_yes_no "Run a real seal now? This uses 1 credit." "n"; then
  say "Sealing..."
  node "$APP_DIR/dist/agent.mjs" once --config "$CONFIG" --monitor "$MONITOR"
fi

RUN_SH="$BASE_DIR/run.sh"
cat > "$RUN_SH" <<EOF
#!/usr/bin/env bash
set -euo pipefail
set -a
. "$ENV_FILE"
set +a
exec node "$APP_DIR/dist/agent.mjs" run --config "$CONFIG"
EOF
chmod 700 "$RUN_SH"

if ask_yes_no "Install and start a systemd user service?" "n"; then
  UNIT_DIR="$HOME/.config/systemd/user"
  UNIT="$UNIT_DIR/lpd-autonomous-evidence-log-cli.service"
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT" <<EOF
[Unit]
Description=LPD Autonomous Evidence Log CLI
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) $APP_DIR/dist/agent.mjs run --config $CONFIG
EnvironmentFile=$ENV_FILE
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=default.target
EOF
  if systemctl --user daemon-reload && systemctl --user enable --now lpd-autonomous-evidence-log-cli.service; then
    say "User service installed and started."
    say "If it stops when you log out, run: loginctl enable-linger $USER"
  else
    say "The service file was written to $UNIT but could not be started."
    say "Start it with: systemctl --user enable --now lpd-autonomous-evidence-log-cli.service"
  fi
fi

say ""
say "Done."
say "Config: $CONFIG"
say "Env:    $ENV_FILE (mode 600)"
say "Data:   $DATA_DIR"
say "Run:    $RUN_SH"
say "Status: node $APP_DIR/dist/agent.mjs status --config $CONFIG"
say "Help:   node $APP_DIR/dist/agent.mjs --help"

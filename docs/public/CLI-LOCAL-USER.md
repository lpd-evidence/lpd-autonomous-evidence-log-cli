# LPD Autonomous Evidence Log CLI

Local user guide.

This guide covers the command line agent, the local MCP server and the local
Claude Desktop setup. It assumes an ordinary user account, not root, and no
system-wide installation.

## What it does

The agent reads a local log file, splits new bytes into batches, hashes each
batch and sends the hash to LPD. The log content stays on the machine.

What LPD receives:

- File name, size and hash.
- Project name.
- Agent signature, when an agent is linked.

What LPD does not receive:

- The log lines.
- The file content.
- Any local path beyond the display name.

Each seal produces a local evidence record with the hash, the batch, the
transaction and, in `mcp` mode, the agent JWS and a verification URL.

## Requirements

Get the API key first at https://laprueba.digital/en/enterprise/. The setup script asks for it.

- Node.js 20 or newer.
- An LPD for Business account and API key.
- Read access to the log file you want to seal.
- Write access to a data directory owned by your user.

No `sudo` is required. Do not install the agent in `/opt` for a local test.

## Install as a local user

Download the CLI zip and unpack it under your home directory:

```bash
mkdir -p "$HOME/lpd-evidence/lpd-autonomous-evidence-log-cli"
unzip lpd-autonomous-evidence-log-cli-0.1.0.zip \
  -d "$HOME/lpd-evidence/lpd-autonomous-evidence-log-cli"
cd "$HOME/lpd-evidence/lpd-autonomous-evidence-log-cli"
```

Check Node:

```bash
node --version
```

If Node is installed in a user directory, put it on `PATH` for this shell:

```bash
export PATH="$HOME/.local/node20/bin:$PATH"
```

Check the CLI:

```bash
node dist/agent.mjs --help
```

Optional: link the command into a user writable npm prefix. Do not use `sudo`.

```bash
npm link
lpd-autonomous-evidence-log-cli --help
```

If `npm link` fails because the global prefix is not writable, keep using
`node dist/agent.mjs`.

## First run

Create a test log:

```bash
printf 'line one\nline two\n' > "$HOME/lpd-test.log"
```

Create a config:

```bash
node dist/agent.mjs init --config "$HOME/lpd-evidence/config.json"
```

`init` creates a config with no monitors. You can use `stamp-file` without a
monitor, or add a monitor to the config.

### Quick test without a monitor

```bash
node dist/agent.mjs stamp-file \
  --file "$HOME/lpd-test.log" \
  --projectName test \
  --config "$HOME/lpd-evidence/config.json" \
  --dry-run
```

Then set the API key and seal for real:

```bash
export LPD_API_KEY='lpd_YOUR_KEY'
node dist/agent.mjs stamp-file \
  --file "$HOME/lpd-test.log" \
  --projectName test \
  --config "$HOME/lpd-evidence/config.json"
```

### Add a monitor

Edit `$HOME/lpd-evidence/config.json`:

```json
{
  "dataDir": "./data",
  "backend": {
    "mode": "api",
    "apiUrl": "https://lpd-stamps.laprueba.digital",
    "mcpUrl": "https://mcp-api.laprueba.digital/mcp",
    "tokenEnv": "LPD_API_KEY",
    "timeoutMs": 60000
  },
  "monitors": [
    {
      "name": "test",
      "source": "/home/YOUR_USER/lpd-test.log",
      "intervalSeconds": 10,
      "batchBytes": 1048576,
      "projectName": "test",
      "useEidas": false,
      "enabled": true
    }
  ]
}
```

Use an absolute path for `source` or a path relative to the config file.
`dataDir` is relative to the config file, so `./data` becomes
`$HOME/lpd-evidence/data`.

Run the monitor once:

```bash
node dist/agent.mjs once --config "$HOME/lpd-evidence/config.json" --dry-run
node dist/agent.mjs once --config "$HOME/lpd-evidence/config.json"
```

## Configuration

Fields:

| Field | Meaning |
|---|---|
| `dataDir` | Directory for `state.json` and `evidence.jsonl`. Relative to the config file. |
| `backend.mode` | `api` for N0, `mcp` for N1 with a hosted agent. |
| `backend.apiUrl` | Backend base URL. |
| `backend.mcpUrl` | Remote MCP URL. |
| `backend.tokenEnv` | Environment variable that holds the API key. Default `LPD_API_KEY`. |
| `backend.token` | Optional literal token. Prefer the environment. |
| `backend.timeoutMs` | Network timeout. |
| `monitors[].name` | Unique monitor name. |
| `monitors[].source` | Local log file. |
| `monitors[].intervalSeconds` | Seconds between batches. Minimum 10. |
| `monitors[].batchBytes` | Maximum bytes per seal. Minimum 1024. |
| `monitors[].projectName` | Name shown in LPD. |
| `monitors[].useEidas` | `true` for eIDAS, `false` for Polygon. |
| `monitors[].enabled` | Whether the monitor runs. |

## API key

Keep the key in an environment file, not in `config.json`:

```bash
cat > "$HOME/lpd-evidence/env" <<'EOF'
LPD_API_KEY=lpd_YOUR_KEY
EOF
chmod 600 "$HOME/lpd-evidence/env"
```

Load it in the current shell:

```bash
set -a
. "$HOME/lpd-evidence/env"
set +a
```

Verify only that it exists, never print the value in a shared log:

```bash
test -n "$LPD_API_KEY" && echo "key loaded"
```

The backend client also accepts an OAuth token in `LPD_OAUTH_TOKEN` if the
configured token variable is empty. API keys do not expire; OAuth tokens do.

## Commands

### `init`

```bash
node dist/agent.mjs init --config PATH [--force]
```

Creates a config and data directory. `--force` overwrites.

### `stamp-file`

```bash
node dist/agent.mjs stamp-file \
  --file PATH \
  --projectName NAME \
  --config PATH \
  [--eidas] \
  [--dry-run]
```

Hashes and seals one file immediately. Useful for conversation exports and
one-off logs. It works without a monitor.

### `once`

```bash
node dist/agent.mjs once --config PATH [--monitor NAME] [--dry-run]
```

Reads each enabled monitor once, or only the named monitor. `--dry-run` writes
an evidence record but does not advance the monitor state. The first real `run` or
`once` therefore seals the whole existing log from byte 0.

### `run`

```bash
node dist/agent.mjs run --config PATH
```

Runs the scheduler until `SIGINT` or `SIGTERM`. Use this for a terminal or a
user service.

### `serve`

```bash
node dist/agent.mjs serve --config PATH
```

Runs the scheduler and a local MCP server over stdio. Use this from Claude
Desktop. Do not run `serve` and `run` at the same time on the same data
directory.

### `serve-env`

```bash
LPD_EVIDENCE_LOG=PATH \
LPD_EVIDENCE_DATA=PATH \
LPD_EVIDENCE_INTERVAL=300 \
LPD_EVIDENCE_BACKEND=api \
LPD_API_KEY='lpd_YOUR_KEY' \
node dist/agent.mjs serve-env
```

Runs the same MCP server using environment variables instead of a config file.
This is the mode used by the Claude Desktop extension.

Variables:

| Variable | Meaning |
|---|---|
| `LPD_EVIDENCE_LOG` | Log file. Required. |
| `LPD_EVIDENCE_DATA` | Data directory. Defaults to `~/.lpd-evidence`. |
| `LPD_EVIDENCE_INTERVAL` | Interval in seconds. Default 300. |
| `LPD_EVIDENCE_PROJECT` | Project name. Defaults to the file name. |
| `LPD_EVIDENCE_BACKEND` | `api` or `mcp`. Default `mcp`. |
| `LPD_EVIDENCE_EIDAS` | `true` or `false`. |
| `LPD_API_KEY` | API key. |

### `status`

```bash
node dist/agent.mjs status --config PATH
```

Shows monitors, offsets, chain, last run and last error.

### `list`

```bash
node dist/agent.mjs list --config PATH [--monitor NAME] [--limit N]
```

Shows recent evidence records, newest first.

### `verify`

```bash
node dist/agent.mjs verify ID --config PATH
```

Shows one evidence record, including `jws` and `verifyUrl` when available.

## Evidence

Files:

```text
$HOME/lpd-evidence/data/state.json
$HOME/lpd-evidence/data/evidence.jsonl
```

Each evidence record contains:

- Monitor and source file.
- Byte range `from` and `to`.
- `bytes`, `sha256`, `keccak256`.
- `chain`, a hash chain over the monitor batches.
- `projectName`, `useEidas`, `backend`.
- `batchId`, `status`, `assurance`.
- `txHash`, `explorerUrl` for Polygon.
- `agentId`, `jws`, `verifyUrl` in `mcp` mode with a hosted agent.
- `dryRun` when it was a dry run.

The content of the log is not stored in LPD. Keep the log and the evidence file
together for a later audit.

## Backend modes

### `api`

The agent calls `POST /api/b2b/stamp` with the API key. The result is N0.

Use this for a first test or when no agent is linked.

### `mcp`

The agent connects to the remote MCP and calls `lpd_stamp` with the hash. If the
API key has a hosted agent, the result is N1 and includes `jws` and
`verifyUrl`. Without a hosted agent the remote MCP still works, typically N0.

Do not send file content. The MCP receives a hash, a file name and a size.

## Claude Desktop and local MCP

The manual local MCP setup uses `serve`. The `.mcpb` extension is the easier
route and does not need a config file.

Manual `claude_desktop_config.json` entry:

```json
{
  "mcpServers": {
    "lpd-evidence": {
      "command": "/home/YOUR_USER/.local/node20/bin/node",
      "args": [
        "/home/YOUR_USER/lpd-evidence/lpd-autonomous-evidence-log-cli/dist/agent.mjs",
        "serve",
        "--config",
        "/home/YOUR_USER/lpd-evidence/config.json"
      ],
      "env": {
        "LPD_API_KEY": "lpd_YOUR_KEY"
      }
    }
  }
}
```

Use absolute paths. Claude Desktop may not inherit your shell `PATH`.

Restart Claude Desktop and ask:

```text
List the LPD Evidence monitors.
```

```text
Show the latest LPD evidence.
```

The local MCP exposes:

- `lpd_monitor_create`
- `lpd_monitor_list`
- `lpd_monitor_pause`
- `lpd_monitor_resume`
- `lpd_evidence_list`
- `lpd_evidence_verify`
- `lpd_stamp_file`

The `.mcpb` extension runs the same server with `serve-env`. It asks for the
API key, log file, interval, project, backend and data directory in the Claude
Desktop form.

## Run as a user service

For a long running local user service, use a systemd user unit. No root is
required.

Create `~/.config/systemd/user/lpd-autonomous-evidence-log-cli.service`:

```ini
[Unit]
Description=LPD Autonomous Evidence Log CLI

[Service]
Type=simple
WorkingDirectory=%h/lpd-evidence/lpd-autonomous-evidence-log-cli
ExecStart=/home/YOUR_USER/.local/node20/bin/node dist/agent.mjs run --config %h/lpd-evidence/config.json
EnvironmentFile=%h/lpd-evidence/env
Restart=always
RestartSec=10
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=default.target
```

Enable it:

```bash
systemctl --user daemon-reload
systemctl --user enable --now lpd-autonomous-evidence-log-cli
systemctl --user status lpd-autonomous-evidence-log-cli
```

To keep it running after logout:

```bash
loginctl enable-linger "$USER"
```

Logs:

```bash
journalctl --user -u lpd-autonomous-evidence-log-cli -f
```

The unit is a user unit. Always use `systemctl --user`. A plain
`systemctl status lpd-autonomous-evidence-log-cli` looks at the system manager,
reports that the unit could not be found and may ask for a password. That is expected.

```bash
systemctl --user status lpd-autonomous-evidence-log-cli --no-pager
systemctl --user is-enabled lpd-autonomous-evidence-log-cli
systemctl --user is-active lpd-autonomous-evidence-log-cli
```

The first check runs when the service starts, not after the interval. The journal
shows the startup line and errors, not each successful seal. Check the evidence and
state files:

```bash
tail -n 1 "$HOME/lpd-evidence/data/evidence.jsonl"
cat "$HOME/lpd-evidence/data/state.json"
```

If the last record has `"dryRun": false` and `state.json` has an `offset` equal to
the log size, the seal worked. You can also run:

```bash
set -a
. "$HOME/lpd-evidence/env"
set +a
node "$HOME/lpd-evidence/lpd-autonomous-evidence-log-cli/dist/agent.mjs" status \
  --config "$HOME/lpd-evidence/config.json"
```

If `state.json` has a `lastError` or no evidence appears, show the full lines:

```bash
journalctl --user -u lpd-autonomous-evidence-log-cli -n 40 --no-pager -l
```

A `--dry-run` does not advance the state, so the first real run seals the whole
existing log from byte 0. This is expected and uses credits for each batch.

Do not enable `serve` and `run` at the same time on the same data directory.

## Security

- Do not run the CLI as root.
- Do not use `sudo` for `init`, `stamp-file`, `once` or the data directory.
- Keep the `env` file at `600`.
- Keep the data directory at `700` if it contains customer evidence.
- Give the local user read access to the log file, nothing more.
- The API key is stored by Claude Desktop for the `.mcpb` extension. Protect
  the Claude Desktop profile.
- Only hashes leave the machine.
- Back up `evidence.jsonl` and `state.json` together with the original logs.
- Rotate the API key from the LPD panel if it is exposed.

## Troubleshooting

### `EACCES: permission denied`

You probably created files with `sudo`. Fix ownership of the directory you
created, or remove the root owned files and start again as your user.

```bash
# Only if you created this directory as root:
sudo chown -R "$USER":"$USER" "$HOME/lpd-evidence"
```

Do not run the CLI with `sudo`.

### `config not found`

Use an absolute path or run from the directory that contains the config:

```bash
node dist/agent.mjs status --config "$HOME/lpd-evidence/config.json"
```

### `missing token`

Load the environment file in the same shell:

```bash
set -a
. "$HOME/lpd-evidence/env"
set +a
test -n "$LPD_API_KEY" && echo "key loaded"
```

### `invalid key`, `401` or `403`

Check the key in the LPD panel. An API key can be revoked or expired.

### `b2b_required`

The account is not enabled for LPD for Business. Use the company account.

### No credits

The account has no stamp credits. Top up or use another account.

### `node: command not found`

Use the absolute Node path, especially in the Claude Desktop config:

```bash
which node
```

```json
"command": "/home/YOUR_USER/.local/node20/bin/node"
```

### Claude Desktop cannot connect to the extension

Check the extension logs and the form values:

- Node 20 or newer.
- The `Log file` path exists and is readable.
- The `Data directory` is empty or writable by your user.
- The `Backend mode` is `api` for a first test.
- The API key is set.

### The first seal does not appear

Check:

```bash
node dist/agent.mjs status --config "$HOME/lpd-evidence/config.json"
```

If this is a user service, use `systemctl --user` and confirm it is active.
The journal only prints the startup line and errors; a successful seal is in
`evidence.jsonl` and `state.json`. A `--dry-run` does not advance the state, so the
first real run seals the whole log from byte 0.

Look at `lastError`, the `offset` and the source path. Check that the file has
new bytes and that the API key is valid.

## Limits

- The CLI and the local MCP only read local paths.
- The `.mcpb` extension runs while Claude Desktop is open.
- A remote server needs the server package and a real service, not a local
  Claude Desktop extension.
- The remote ChatGPT connector does not configure this local daemon.
- Cloud sources such as S3, CloudWatch and webhooks are not part of this
  version.
- No web dashboard, alerting or full Merkle tree yet.

## Uninstall

Stop the user service, then remove the local directory and, if you want, the
data directory:

```bash
systemctl --user disable --now lpd-autonomous-evidence-log-cli
rm -rf "$HOME/lpd-evidence/lpd-autonomous-evidence-log-cli"
```

Keep the data directory if you need the evidence:

```text
$HOME/lpd-evidence/data
```

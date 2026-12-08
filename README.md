# LPD Autonomous Evidence Log CLI

Local agent to seal logs and files with LPD on a schedule.

- Local user guide: [docs/CLI-LOCAL-USER.md](docs/CLI-LOCAL-USER.md)
- Claude Desktop MCP package guide: [docs/MCP-CLAUDE-DESKTOP.md](docs/MCP-CLAUDE-DESKTOP.md)

## Before you start

You need an LPD for Business account and an API key. Get it at:

https://laprueba.digital/en/enterprise/

The setup script asks for the key. Do not commit the key or put it in the chat.

## Quick setup

```bash
wget -O lpd-cli-setup.sh https://raw.githubusercontent.com/lpd-evidence/lpd-autonomous-evidence-log-cli/main/lpd-cli-setup.sh
bash lpd-cli-setup.sh
```

The script asks for the API key, log file, project, interval and seal mode. It
writes the config and env file, runs a dry test and can install a systemd user
service.

The official copy is at `https://laprueba.digital/mcp/download/lpd-cli-setup.sh`
once published.

## From GitHub

```bash
git clone https://github.com/lpd-evidence/lpd-autonomous-evidence-log-cli.git
cd lpd-autonomous-evidence-log-cli
npm install
npm run build
node dist/agent.mjs --help
```

The repository includes the compiled `dist/`. If you change `src/`, run
`npm run build` again.

- Reads local logs.
- Batches new bytes.
- Computes SHA-256 and keccak256.
- Chains the hashes to prove order.
- Seals each batch with LPD.
- Stores the receipts on the company server.

The log content never leaves the machine. Only the hash is sent.

## Requirements

- Node.js 20 or newer.
- An LPD for Business account and API key from https://laprueba.digital/en/enterprise/.
- Read access to the logs.

## Installation

```bash
cd /opt/lpd-autonomous-evidence-log-cli
npm install
npm run build
```

Optional: link the CLI command:

```bash
npm link
lpd-autonomous-evidence-log-cli --help
```

Or use the bundle directly:

```bash
node dist/agent.mjs --help
```

## Claude Desktop extension

The `lpd-autonomous-evidence-log-0.1.0.mcpb` file installs the agent as a local
extension in Claude Desktop.

- It asks for the API key, log, interval, project, mode and data directory.
- It starts the scheduler and the `lpd_monitor_*` tools.
- It runs while Claude Desktop is open.
- Only hashes are sent.

For a 24/7 server, use this package with systemd. The extension is for the machine
that holds the logs and for Claude Desktop.

## Configuration

Copy the examples and edit them:

```bash
cp config.example.json config.json
cp env.example env
chmod 600 config.json env
```

For a local test without touching `/var/lib`:

```bash
node dist/agent.mjs init --config ./local.json
```

Then edit the monitor in `local.json`. The `dataDir` will be `./data`.

`config.json`:

```json
{
  "dataDir": "/var/lib/lpd-autonomous-evidence-log-cli",
  "backend": {
    "mode": "mcp",
    "mcpUrl": "https://mcp-api.laprueba.digital/mcp",
    "apiUrl": "https://lpd-stamps.laprueba.digital",
    "tokenEnv": "LPD_API_KEY",
    "timeoutMs": 60000
  },
  "monitors": [
    {
      "name": "nginx-error",
      "source": "/var/log/nginx/error.log",
      "intervalSeconds": 300,
      "batchBytes": 1048576,
      "projectName": "nginx-error",
      "useEidas": false,
      "enabled": true
    }
  ]
}
```

`env`:

```bash
LPD_API_KEY=lpd_...
```

The key does not go in `config.json` or in git.

## Modes

### `mcp`

Uses the remote MCP and the hosted agent. If the connector has a linked agent, the
seal is N1 and returns a JWS and a verification URL.

```json
"mode": "mcp"
```

### `api`

Calls `/api/b2b/stamp` directly. The seal is N0.

```json
"mode": "api"
```

## Usage

Test without spending credits:

```bash
node dist/agent.mjs once --config config.json --dry-run
```

Seal once:

```bash
node dist/agent.mjs once --config config.json
```

Continuous daemon:

```bash
node dist/agent.mjs run --config config.json
```

Status:

```bash
node dist/agent.mjs status --config config.json
```

Evidence:

```bash
node dist/agent.mjs list --config config.json --limit 20
node dist/agent.mjs verify <id> --config config.json
```

Seal a single file, for example an exported conversation:

```bash
node dist/agent.mjs stamp-file \
  --file ./conversation.json \
  --projectName session-2026-12-04 \
  --config config.json
```

## System service

```bash
sudo useradd --system --home /var/lib/lpd-autonomous-evidence-log-cli --shell /usr/sbin/nologin lpd-evidence
sudo mkdir -p /var/lib/lpd-autonomous-evidence-log-cli /etc/lpd-autonomous-evidence-log-cli
sudo chown -R lpd-evidence:lpd-evidence /var/lib/lpd-autonomous-evidence-log-cli
sudo cp systemd/lpd-autonomous-evidence-log-cli.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lpd-autonomous-evidence-log-cli
```

The service user needs read access to the logs. If not, add it to the relevant group:

```bash
sudo usermod -aG adm lpd-evidence
sudo systemctl restart lpd-autonomous-evidence-log-cli
```

## Local MCP for Claude Desktop

The `serve` mode starts the scheduler and an MCP server over stdio.

```json
{
  "mcpServers": {
    "lpd-evidence": {
      "command": "node",
      "args": [
        "/opt/lpd-autonomous-evidence-log-cli/dist/agent.mjs",
        "serve",
        "--config",
        "/etc/lpd-autonomous-evidence-log-cli/config.json"
      ],
      "env": {
        "LPD_API_KEY": "lpd_..."
      }
    }
  }
}
```

Do not run `serve` and `run` at the same time on the same `dataDir`.

Tools:

- `lpd_monitor_create`
- `lpd_monitor_list`
- `lpd_monitor_pause`
- `lpd_monitor_resume`
- `lpd_evidence_list`
- `lpd_evidence_verify`
- `lpd_stamp_file`

Example chatbot request:

```text
Monitor /var/log/nginx/error.log every 300 seconds and seal it with LPD.
```

## Evidence

Stored in:

```text
/var/lib/lpd-autonomous-evidence-log-cli/state.json
/var/lib/lpd-autonomous-evidence-log-cli/evidence.jsonl
```

Each record includes:

- Monitor and file.
- Byte range.
- SHA-256 and keccak256 of the batch.
- Chained hash.
- Batch, transaction, JWS and verification URL, if present.
- Backend response.

The content is not stored in LPD. The company keeps the log and the receipt.

## v1 limits

- Local files only.
- No S3, CloudWatch or webhooks.
- The ChatGPT remote MCP cannot configure this daemon.
- Chatbot configuration uses Claude Desktop and the local MCP.
- No web dashboard or alerts.
- No full Merkle tree per batch.

## Security

- The key goes through the environment, never in the chat.
- The `env` file must be mode 600.
- The daemon only reads the configured files.
- Only hashes are sent.
- Receipts are stored locally.

## License

MIT. See [LICENSE](LICENSE).

Copyright (c) 2026 Stream Servers LTD.

The bundled `dist/agent.mjs` includes third-party MIT code. See
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

# LPD Autonomous Evidence Log for Claude Desktop

Local extension to seal logs and files with LPD.

## Install

1. Open Claude Desktop.
2. Settings, Extensions.
3. Install `lpd-autonomous-evidence-log-0.1.0.mcpb` or drag it onto the window.
4. Fill in the form.

Fields:

- **LPD API key**: your `lpd_...` key. Get it at https://laprueba.digital/en/enterprise/.
- **Log file**: the file you want to seal.
- **Interval (seconds)**: how often new bytes are sealed.
- **Project name**: the name shown in LPD.
- **Backend mode**: `mcp` for N1 with your hosted agent, `api` for N0.
- **Use eIDAS**: a qualified timestamp instead of Polygon.
- **Data directory**: where state and evidence are stored. Defaults to `~/.lpd-evidence`.

## Usage

Ask the chat:

```text
Monitor /path/to/log every 300 seconds and seal it with LPD.
```

Or use the tools:

- `lpd_monitor_create`
- `lpd_monitor_list`
- `lpd_monitor_pause`
- `lpd_monitor_resume`
- `lpd_evidence_list`
- `lpd_evidence_verify`
- `lpd_stamp_file`

## Evidence

In the data directory:

```text
config.json
state.json
evidence.jsonl
```

Each record includes the hash, the chain, the batch, the transaction and the JWS
if present.

The log content never leaves the machine. Only the hash is sent.

## Limits

- The extension runs on this machine.
- The scheduler runs while Claude Desktop is open.
- For a 24/7 server, use the server package with systemd.
- It cannot read logs from a remote server unless the path is mounted.
- ChatGPT does not install `.mcpb`; its remote connector is a different flow.

## Security

- Claude Desktop stores the API key in its local configuration.
- The data file must be private.
- The daemon only reads the file you specify.
- Only hashes are sent.

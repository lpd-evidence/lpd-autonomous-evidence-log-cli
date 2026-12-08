# LPD Autonomous Evidence Log: Claude Desktop MCP Package

This guide covers the `.mcpb` extension for Claude Desktop and the local MCP
server it starts. It is based on a real working session with a JSON file, a
300 second monitor and Polygon stamps.

## What the package is

`lpd-autonomous-evidence-log-0.1.0.mcpb` is a Claude Desktop extension.

It contains:

- The local MCP server.
- The scheduler.
- The hashing and stamping agent.
- The extension manifest.
- The configuration form.
- The icon.

The package is installed by double clicking it or by dragging it into Claude
Desktop. Claude Desktop then asks for the settings and starts the server.

The extension sends only hashes to LPD. The file content stays on the machine.

## Compatibility

| Client | How it works |
|---|---|
| Claude Desktop | Double click the `.mcpb`. The extension installer opens and asks for the settings. |
| Other MCP capable desktop or IDE | The `.mcpb` installer is Claude Desktop specific. Use the CLI package and run `serve` or `serve-env` with that client's own MCP configuration. |
| ChatGPT web or remote connector | It does not install `.mcpb`. It uses the remote MCP connector and OAuth, which is a different flow. |
| CLI and server | Use `lpd-autonomous-evidence-log-cli` and a `local.json` config. |

The underlying MCP server is portable because it speaks stdio MCP. The `.mcpb`
packaging and the one click install are Claude Desktop features.

## Install in Claude Desktop

1. Open Claude Desktop.
2. Double click `lpd-autonomous-evidence-log-0.1.0.mcpb`, or drag it into the
   window.
3. Fill in the form.
4. Save.
5. Open a new chat and ask for a monitor or for evidence.

The package is unsigned. Claude Desktop may ask for confirmation before
installing.

## The configuration form

| Field | Required | Meaning |
|---|---|---|
| LPD API key | Yes | Your `lpd_...` key. Claude Desktop stores it locally. |
| Log file | Yes | Local file to watch. The content stays on the machine. |
| Interval (seconds) | No | How often to seal new bytes. Default 300. Minimum 10. |
| Project name | No | Name recorded in LPD. Defaults to the file name, but setting it explicitly avoids the placeholder problem described below. |
| Backend mode | No | `mcp` for the remote MCP and N1 with a hosted agent, `api` for N0 directly. |
| Use eIDAS | No | Uses a qualified timestamp instead of Polygon. |
| Data directory | No | Where state and evidence are stored. Defaults to `~/.lpd-evidence`. |

Use an absolute path for the log file. `~` is not expanded by the agent.

## What happens after saving

The extension starts the server with `serve-env`.

It creates:

```text
~/.lpd-evidence/config.json
~/.lpd-evidence/state.json
~/.lpd-evidence/evidence.jsonl
```

The built in monitor is named `log`. It watches the selected file and seals new
bytes on the interval.

The first seal usually happens at startup. Later seals happen when the interval
passes and the file has new bytes.

The extension runs while Claude Desktop is open. It is not a system service.

## Tools exposed to Claude

- `lpd_monitor_list`
- `lpd_monitor_create`
- `lpd_monitor_pause`
- `lpd_monitor_resume`
- `lpd_evidence_list`
- `lpd_evidence_verify`
- `lpd_stamp_file`

Typical requests:

```text
Monitor the log.
```

```text
Show the latest evidence.
```

```text
Pause the log monitor.
```

```text
Stamp this file with project name LPD Log 1.
```

## A real working session

The following is an example of the extension working with a JSON file.

Monitor:

```text
Status: enabled
Source: /home/max/Descargas/13422.jpg-pruebas-lpd/metadata-verificacion.json
Interval: 300 seconds
Last error: none
Last run: 2026-12-04 11:33 UTC
```

Latest evidence:

| Field | Latest | Previous |
|---|---|---|
| Time UTC | 11:33:17 | 11:28:17 |
| Range | bytes 0 to 1357 | bytes 0 to 1343 |
| SHA-256 | a3f6160c ... 2d38cc0 | 3cbae8bf ... c54c6ed |
| Status | completed, confirmed | completed, confirmed |
| Assurance | N0 | N0 |
| Block | 98452336 | 98452136 |

The latest Polygon transaction started with `0xdeb25730` and the previous one
with `0x68c5d182`. The account had 157 credits remaining.

This confirms the basic flow:

- The file was read locally.
- The hash was sent to LPD.
- The batch was confirmed on Polygon.
- The evidence was stored locally.

## Project name behavior

The session exposed three different names:

- `${user_config.project_name}` in an early record.
- `log de prueba` in a later record.
- `LPD Log 1` in the monitor configuration.

The cause:

- The extension form's Project name is passed to the agent through the
  `LPD_EVIDENCE_PROJECT` environment variable.
- The `serve-env` mode rewrites the built in `log` monitor with the form values
  on every launch.
- If the Project name field is empty, the literal placeholder
  `${user_config.project_name}` can reach the agent and become the project name
  of the monitor.
- Re-saving the monitor through the MCP tool changes the config, but the next
  extension launch can overwrite the `log` monitor with the form value again.

Recommended practice:

1. Set Project name explicitly in the Claude Desktop form.
2. Restart the extension or save the form again.
3. Use the same name in the form, in `lpd_monitor_create` and in `lpd_stamp_file`.
4. Check `lpd_monitor_list` after the restart.

The form is the source of truth for the built in `log` monitor.

## Re-saving a monitor

Re-saving the monitor with the same name keeps its state.

The state is stored by monitor name in `state.json`. Replacing the monitor
config does not reset the offset, the chain or the last evidence ID.

The session confirmed this:

```text
State: offset 1357, same chain, same last evidence ID 407a7439...
Source, interval, batch size: unchanged
Nothing new is sealed until the file grows
```

A new seal after that used the new project name.

## Why the last run does not change

`lastRun` is the time of the last seal or the last rotation, not the time of the
last poll.

If the file has no new bytes, the monitor is skipped and `lastRun` stays the
same. That is expected.

To force new work, append a line to the file.

## File editors and inode changes

The session showed this:

- The file grew by 21 bytes.
- The inode changed from 1359424 to 1359430.
- The new seal started at byte 0 and covered the whole file.
- The chain value changed.

This is normal when an editor saves by writing a new file and renaming it.

What the agent does:

- It compares the stored inode with the current inode.
- If the inode changed, or the file is smaller than the stored offset, it starts
  at byte 0.
- The new batch is the whole file.
- The chain is recomputed from the chain stored in `state.json` and the new
  batch hash, so the record remains part of the monitor history.
- The old records stay in `evidence.jsonl`.

The byte range restarts, not the ledger of old records. The old hashes are the
link to the previous versions.

For append only logs, use a tool that appends in place, such as `tee -a` or a
logger. Then the monitor reads only the new bytes.

## Dry run

A dry run hashes the file and writes an evidence record with `dryRun: true`. It
does not call LPD, does not seal on chain and does not use credits.

In the session:

```text
File: metadata-verificacion.json, 1357 bytes
SHA-256: a3f6160c ... 2d38cc0
No credit used
```

A dry run is useful to check the project name, the hash and the source before a
real seal.

## Assurance and credits

- `api` mode: N0.
- `mcp` mode: N1 when the API key has a hosted agent, typically N0 otherwise.
- Each real stamp uses credits.
- A dry run does not use credits.
- eIDAS is off by default. Turn on `Use eIDAS` for a qualified timestamp
  instead of Polygon.

In the session the assurance was N0 and the seals used Polygon. The account
went from 157 to 156 credits after one new seal.

## Evidence

Each record in `evidence.jsonl` includes:

- Monitor and source.
- `from` and `to` byte offsets.
- `bytes`, `sha256` and `keccak256`.
- `chain`.
- `projectName`, `useEidas` and `backend`.
- `batchId`, `status` and `assurance`.
- `txHash` and `explorerUrl` for Polygon.
- `agentId`, `jws` and `verifyUrl` in N1.
- `dryRun` when applicable.

The latest/previous view in Claude is built from those records.

To verify an N1 record, use the `verifyUrl` or `lpd_evidence_verify` with the
evidence ID.

## Troubleshooting

### Claude Desktop cannot connect to the extension

Check the extension logs in Claude Desktop and verify:

- Node 20 or newer is available.
- The Log file exists and is readable.
- The Data directory is empty or writable.
- Backend mode is `api` for a first test.
- The API key is set.

### The project name is `${user_config.project_name}`

The Project name field was empty or the app did not substitute it. Set an
explicit name in the form, save and restart the extension.

### The monitor says enabled but does not seal

- The file has no new bytes.
- The interval has not passed.
- `lastRun` is the last seal, not the last poll.
- Append a line to test.
- Check `lastError` with `lpd_monitor_list`.

### The offset went back to 0

The file was rewritten and the inode changed, or the file became smaller. The
agent starts at 0 and covers the whole file. The old evidence remains.

### The project name changed after a restart

The extension form overwrites the built in `log` monitor on each launch. Set the
name in the form, not only in the monitor tool.

### N0 instead of N1

- The backend mode is `api`.
- The API key has no hosted agent.
- The agent was not linked.

Use `mcp` mode and enroll an agent to get N1.

### No credits

The account has no stamp credits. Top up or use another account.

### The extension says the package is unsigned

Claude Desktop may ask for confirmation. The package can be signed with
`mcpb sign` if your distribution requires it.

## Security

- The API key is stored by Claude Desktop in its local configuration.
- The extension reads only the selected file.
- Only hashes leave the machine.
- The data directory contains evidence and state. Keep it private.
- Do not share the Claude Desktop profile if it contains the API key.
- Rotate the key from the LPD panel if it is exposed.
- Back up `evidence.jsonl`, `state.json` and the original file together.

## Limits

- The extension runs only while Claude Desktop is open.
- It only reads local paths.
- It does not read a remote server log unless the path is mounted.
- It is not a replacement for the server daemon.
- For 24/7 monitoring use the CLI server package with systemd.
- The `.mcpb` is Claude Desktop specific.
- Other MCP clients can use the CLI server with their own configuration.
- ChatGPT uses the remote connector, not this package.
- Cloud sources such as S3, CloudWatch and webhooks are not part of this
  version.
- No web dashboard or alerting yet.

## Uninstall

1. Open Claude Desktop settings.
2. Extensions.
3. LPD Autonomous Evidence Log.
4. Uninstall.

The data directory is kept. Remove it if you no longer need the evidence:

```text
~/.lpd-evidence
```

## References

- CLI local user guide: `docs/CLI-LOCAL-USER.md`.
- CLI server package: `lpd-autonomous-evidence-log-cli-0.1.0.zip`.
- Extension package: `lpd-autonomous-evidence-log-0.1.0.mcpb`.

## The short version

- Double click the `.mcpb`.
- Fill the form with an explicit project name.
- Use `api` for the first test.
- Check the monitor and the evidence.
- A real seal uses 1 credit and Polygon.
- The content stays local.
- For N1 use `mcp` and a hosted agent.
- For 24/7 use the CLI server, not Claude Desktop.

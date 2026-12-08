# LPD Autonomous Evidence: Public Documentation

Public developer documentation for the LPD Autonomous Evidence packages.

No API keys, tokens, private keys, customer data or personal paths are included.
Examples use placeholders.

## Guides

- `CLI-LOCAL-USER.html`: CLI usage for a local user, no sudo.
- `MCP-CLAUDE-DESKTOP.html`: the Claude Desktop `.mcpb` package.
- `REMOTE-CONNECTOR.html`: the remote MCP connector, OAuth, Bearer and verified
  agents.

## Public endpoints

```text
https://mcp-api.laprueba.digital/mcp
https://auth.laprueba.digital
https://agent-identity.laprueba.digital
```

The endpoints are public by design and protected by OAuth, API keys, scopes,
B2B accounts, credits and rate limits.

## Security note

The API key and the OAuth tokens are secrets. Do not put them in URLs that are
logged or shared. Use the `Authorization` header.

The public docs describe the public contract. Internal storage, migration and
infrastructure details are not included in this edition.

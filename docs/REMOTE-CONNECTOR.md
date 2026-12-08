# LPD Remote MCP Connector: OAuth, Bearer and Verified Agents

This guide covers the remote MCP connector at `mcp-api.laprueba.digital`.

It explains:

- The OAuth 2.1 flow used by ChatGPT and Claude.
- The Bearer API key alternative.
- The MCP tools.
- Agent verified sealing, N0 and N1.
- The JWS and the public verification.
- Connector setup and troubleshooting.

The remote connector is not the local Claude Desktop extension. The local
extension runs on your machine and watches a local file. The remote connector
runs on LPD infrastructure and is used from ChatGPT, Claude or any MCP client
that can reach the public endpoint.

## The endpoint

```text
https://mcp-api.laprueba.digital/mcp
```

Protected resource metadata:

```text
https://mcp-api.laprueba.digital/.well-known/oauth-protected-resource
```

The metadata tells the client:

- The resource is `https://mcp-api.laprueba.digital/mcp`.
- The authorization server is `https://auth.laprueba.digital`.
- The scopes are `mcp:stamp`, `mcp:agents` and `mcp:verify`.
- Bearer tokens go in the `Authorization` header.

Without a credential the endpoint returns:

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://mcp-api.laprueba.digital/.well-known/oauth-protected-resource"
```

That 401 is what starts OAuth in ChatGPT and Claude.

## Authentication options

| Method | Use case | Credential |
|---|---|---|
| OAuth 2.1 | ChatGPT, Claude and interactive connectors | Access token JWT |
| Bearer API key | curl, scripts, MCP clients with header support | `lpd_...` |
| Query token | Legacy clients | `?token=lpd_...` |

The remote server accepts both:

- A Bearer value starting with `lpd_` is treated as an API key.
- Any other Bearer value is validated as an OAuth JWT against
  `https://auth.laprueba.digital/jwks`.

The API key does not expire. OAuth access tokens do. OAuth also has refresh
tokens.

## OAuth 2.1 flow

The authorization server is `https://auth.laprueba.digital`.

Key endpoints:

| Endpoint | URL |
|---|---|
| Discovery | `https://auth.laprueba.digital/.well-known/openid-configuration` |
| Authorization | `https://auth.laprueba.digital/auth` |
| Token | `https://auth.laprueba.digital/token` |
| JWKS | `https://auth.laprueba.digital/jwks` |
| Dynamic client registration | `https://auth.laprueba.digital/reg` |
| Introspection | `https://auth.laprueba.digital/token/introspection` |
| Revocation | `https://auth.laprueba.digital/token/revocation` |

Flow:

1. The MCP client reads the protected resource metadata.
2. It registers a client with DCR, or uses a pre-registered client.
3. It starts the authorization code flow with PKCE S256.
4. The user signs in with Google at `auth.laprueba.digital`.
5. The consent page shows the account, the B2B status and the scopes.
6. The client exchanges the code for a JWT access token.
7. The client calls the MCP endpoint with `Authorization: Bearer <jwt>`.

The consent requires a B2B account. A non B2B account is blocked at login with
`b2b_required`.

The access token is a JWT with:

- `iss`: `https://auth.laprueba.digital`
- `aud`: `https://mcp-api.laprueba.digital/mcp`
- `sub`: the Firebase UID
- `scope`: the granted scopes

The remote MCP validates `iss`, `aud` and `exp` with the public JWKS.

## Bearer API key

For clients that cannot or do not want to do OAuth:

```http
Authorization: Bearer lpd_YOUR_KEY
```

Or the legacy form:

```text
https://mcp-api.laprueba.digital/mcp?token=lpd_YOUR_KEY
```

The API key is the same key used for the LPD B2B API. It belongs to an account,
not to a browser session.

The remote MCP uses the API key to:

- Call the backend.
- Load or create the hosted agent entry for that key.
- Sign N1 when a hosted agent exists.

The API key route is convenient for curl, CI, scripts and MCP clients that only
support a custom header. ChatGPT and Claude normally use OAuth.

Do not put the API key in a URL that is logged or shared. The `?token=` form is
legacy and should be replaced by the header when possible.

## Tools

### `lpd_stamp`

Seals text or a hash.

Arguments:

- `text`: literal text.
- `hash`: precomputed hash.
- `fileName`: display name.
- `fileSize`: size.
- `mode`: `blockchain` or `eidas`.
- `projectName`: project name.

The result includes the batch, the status, the assurance, the transaction and,
when an agent signs, the JWS and a verification URL.

### `lpd_agent_status`

Shows the agent linked to the connector and the agents in the account.

When no hosted agent is linked, it lists the account agents and explains how to
enroll one with a one time code.

### `lpd_agent_enroll`

Links a domain verified agent to the connector.

Arguments:

- `code`: one time code from the LPD dashboard.
- `public_key_pem`: the agent public key.
- `alg`: `ES256`.
- `jws`: the enrollment proof.

The remote MCP stores the private key in its hosted key store. The key is
encrypted with AES-256-GCM at rest.

### `lpd_verify`

Verifies an agent JWS.

Arguments:

- `agent_id`
- `jws`

It returns the agent, the payload and the validity. The public page is also
available at `agent-identity.laprueba.digital`.

## Agent verified sealing

This is the part that turns a stamp into attributable evidence.

### N0 and N1

| Level | Meaning | How |
|---|---|---|
| N0 | Account level stamp | API key or OAuth token, no agent signature |
| N1 | Agent level stamp | A linked agent signs the batch |

The agent is optional. An API key alone gives N0. N1 and the JWS require an
enrolled agent.

### The agent identity

An agent has:

- `agent_id`, for example `agt_...`
- `key_id`
- A public key
- A domain and a verification status
- A status: registered, domain verified, active or revoked
- An operator

To use N1:

1. Create the agent in the LPD dashboard.
2. Verify the domain.
3. Generate a one time code.
4. Run `lpd_agent_enroll` with the code and the agent public key.
5. The agent becomes active and the hosted key is stored.

### The signature

For each stamp the remote MCP builds an agent block:

```json
{
  "v": "lpd-agent/1",
  "id": "agt_...",
  "key_id": "...",
  "ts": 1700000000000,
  "nonce": "...",
  "sig": "eyJ..."
}
```

The signed payload covers:

- The agent id and key id.
- The timestamp and nonce.
- The file name, size and hash.
- The mode and the project name.

The signature is ES256 over a canonical JSON payload. The result is a JWS.

### The result

When an agent signs, `lpd_stamp` returns:

- `Assurance: N1`
- The agent id and key id.
- `Agent proof (JWS)` with the JWS.
- A `Verify` URL.

The backend verifies the agent block before accepting the stamp. The evidence is
stored in the public registry.

### Verification

The JWS can be verified:

- With `lpd_verify`.
- On the public page:

```text
https://agent-identity.laprueba.digital/?id=agt_...&jws=eyJ...
```

The page shows:

- The agent.
- The key.
- The domain.
- The payload.
- The validity of the signature.

The JWS is the proof that the agent, and not only the account, produced the
stamp.

### Conversation and decision evidence

The N1 stamp covers the hash of what you send. For a conversation:

1. Export or assemble the session text.
2. Hash it locally, or send the text to `lpd_stamp`.
3. Keep the text and the evidence record together.

For a decision or an agent output, the same applies. LPD receives the hash, not
the content. The company keeps the content and the proof.

### Hosted key and store

The remote MCP holds the agent private key for the hosted flow.

- The key is encrypted with AES-256-GCM.
- The store is keyed by UID for OAuth connections.
- The legacy API key path uses the hash of the API key.
- A key is never returned to the client.

If you already had a hosted agent under an API key and you move to OAuth, the
store may not find it under the UID. Use the same agent key path or migrate the
store. This is a known migration detail.

### API only N1

The remote MCP can sign N1 because it holds the hosted key.

A plain REST integration that calls `/api/b2b/stamp` directly does not sign for
you. For N1 from a script or a daemon:

- Use the remote MCP tools with a Bearer token.
- Or hold the agent private key in your own daemon and sign the agent block
  yourself.
- Or use the local evidence agent, which can use the remote MCP hosted agent.

There is no public REST endpoint that signs with the hosted key outside the MCP.

## Connector setup

### ChatGPT

1. Enable developer mode or the connector option in your workspace.
2. Add a custom connector with:

```text
https://mcp-api.laprueba.digital/mcp
```

3. ChatGPT reads the 401 and starts OAuth.
4. Sign in with Google at `auth.laprueba.digital`.
5. Authorize the scopes.
6. The four tools appear.

ChatGPT uses OAuth. It does not use the Bearer API key in the connector form.

### Claude

1. Add a remote MCP connector with the same URL.
2. Claude reads the metadata and starts OAuth.
3. Sign in and authorize.
4. Use the tools.

The local Claude Desktop extension is a different package. The remote connector
is the hosted endpoint.

### Other MCP clients

Clients that support streamable HTTP MCP can use:

```json
{
  "mcpServers": {
    "lpd": {
      "url": "https://mcp-api.laprueba.digital/mcp",
      "headers": {
        "Authorization": "Bearer lpd_YOUR_KEY"
      }
    }
  }
}
```

If the client supports OAuth discovery, use the URL only and let it discover the
metadata.

## Example prompts

The user does not calculate hashes.

Ask the assistant in natural language. The assistant creates the content, prepares
the hash with its own tools or through the MCP host, and calls `lpd_stamp`. The
user only sees the batch, the transaction and the verification.

### Stamp this image with blockchain

Say:

```text
Generate an image of a lighthouse at sunset and stamp it with blockchain.
```

What happens:

- The assistant creates the image in the chat.
- The assistant or its MCP host computes the keccak256 of the image.
- The assistant calls `lpd_stamp` with `hash`, `fileName`, `fileSize`,
  `mode: blockchain` and `projectName`.
- The image stays in the chat. Only the hash goes to LPD.
- N0 with an API key. N1 with an enrolled agent.
- The result includes the Polygon transaction, the block and the explorer URL.
- In N1 it also includes the JWS and `verifyUrl`.

The MCP server receives a hash, not the image. The user does not run a hash
command.

### Stamp this session with eIDAS

Say:

```text
Stamp this session with eIDAS.
```

What happens:

- The assistant sends the session text with `text`, or its SHA-256 with `hash`.
- The assistant calls `lpd_stamp` with `mode: eidas`.
- The result is a qualified eIDAS timestamp.
- N0 with an API key. N1 with an enrolled agent, plus JWS and `verifyUrl`.
- The session content stays in the chat. Only the hash goes to LPD.

### Make me a .txt or a .doc and stamp it with eIDAS and blockchain

Say:

```text
Write a .txt about the meeting and stamp it with eIDAS and blockchain.
```

```text
Create a .doc with the summary and stamp it with eIDAS and blockchain.
```

What happens:

- The assistant writes the content and provides the file.
- The assistant or its MCP host computes the SHA-256 and the keccak256.
- For a `.txt`, the assistant can also send the text directly with `text`.
- The assistant calls `lpd_stamp` twice: one `mode: eidas` and one
  `mode: blockchain`.
- Each real stamp uses one credit. The two calls create two evidence records.
- With an agent both are N1 and both include a JWS and a `verifyUrl`.
- The file content stays in the chat. Only hashes go to LPD.

The assistant handles the hash. The user does not.

### What the assistant can do

- Create the image, text or document in the chat.
- Hash it with a code tool or through the MCP host.
- Call the MCP tool.
- Return the batch, the transaction, the JWS and the verification URL.
- Repeat for eIDAS and blockchain.

### What the MCP server itself cannot do

- Read a local file outside the chat.
- Receive a binary image. It receives a hash.
- Create a file on disk by itself.
- Combine eIDAS and blockchain in one call. Use two calls.

### Developer note

- The remote MCP `lpd_stamp` accepts `text` or `hash`.
- For a direct API or curl client, the caller computes the hash. The user in a
  chat does not.
- eIDAS uses SHA-256. Blockchain uses keccak256, not SHA3-256.
- For local files, the local evidence agent can hash and seal in one step:

```bash
node dist/agent.mjs stamp-file --file image.jpg --projectName image-proof
```

- The `.txt` content can be sent as `text`. A binary `.doc` must be hashed by the
  host or by the local agent.

## Troubleshooting

### 401 with a Bearer API key

- The key is not `lpd_...`.
- The key is revoked or expired.
- The key is not in the API key index.
- The backend rejects the key.

### 401 with OAuth

- The token expired.
- `iss` or `aud` does not match.
- The JWKS is not reachable.
- The client did not complete the consent.
- The client is not registered.

### `b2b_required`

The account is not enabled for LPD for Business. The consent is blocked or the
backend returns 403.

### OAuth client cannot register

The auth server requires `id_token_signed_response_alg` compatible with its
ES256 JWKS. The provider client defaults handle this. If you build a custom
client, request `ES256`.

### The consent does not show the company

The Firebase user or the company data is missing. Check `users/{uid}`.

### The tools appear but a stamp fails

- The account has no credits.
- The API key is not B2B.
- The agent is not active.
- The mode is eIDAS and the hash is not SHA-256.
- The backend rejected the agent block.

### N0 instead of N1

- No agent is linked.
- The mode is `api`.
- The hosted agent is not enrolled.
- The API key path and the OAuth UID point to different store entries.

### The JWS verification fails

- The agent is revoked.
- The payload was changed.
- The JWS was truncated.
- The agent id and the JWS do not match.

### ChatGPT connector keeps asking to authorize

- The client session was cleared.
- The token was revoked.
- The consent was denied.
- The redirect URI changed.

## Security

- OAuth uses PKCE and short lived access tokens.
- The API key is a long lived secret. Store it in an environment variable.
- The agent private key never leaves the hosted store.
- The JWS proves the agent, not just the account.
- Only hashes or the text you explicitly send leave the client.
- The public registry exposes the agent public data, never the private key.
- Revoke a compromised agent in the dashboard.
- Rotate a compromised API key in the dashboard.

## Limits

- The remote MCP is hosted. It does not read local files.
- For local logs use the local evidence agent.
- For a server daemon use the CLI package.
- The remote connector requires a B2B account for OAuth.
- N1 requires an enrolled agent.
- The hosted key is not exposed through a REST signing endpoint.
- The remote ChatGPT connector is not the local `.mcpb`.
- The local `.mcpb` is not the remote connector.
- The API key Bearer path is for clients that support custom headers.
- ChatGPT uses OAuth in the connector UI.

## References

- Local Claude Desktop extension: `lpd-autonomous-evidence-log-0.1.0.mcpb`.
- CLI and server: `lpd-autonomous-evidence-log-cli-0.1.0.zip`.
- Local guides: `docs/MCP-CLAUDE-DESKTOP.html` and `docs/CLI-LOCAL-USER.html`.
- Remote MCP endpoint: `https://mcp-api.laprueba.digital/mcp`.
- Auth server: `https://auth.laprueba.digital`.
- Public agent page: `https://agent-identity.laprueba.digital`.

## The short version

- Remote URL: `https://mcp-api.laprueba.digital/mcp`.
- OAuth for ChatGPT and Claude.
- Bearer `lpd_...` for curl, scripts and MCP clients with headers.
- API key alone gives N0.
- An enrolled agent gives N1, a JWS and a verify URL.
- The agent key is hosted and encrypted.
- Only hashes leave the client.
- The remote connector is not the local Claude Desktop extension.

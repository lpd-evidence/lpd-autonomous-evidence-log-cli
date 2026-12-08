import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { BackendConfig, StampInput, StampOutcome } from './types.js';

const DEFAULT_API_URL = 'https://lpd-stamps.laprueba.digital';
const DEFAULT_MCP_URL = 'https://mcp-api.laprueba.digital/mcp';

export function resolveToken(backend: BackendConfig): string {
  const envName = backend.tokenEnv || 'LPD_API_KEY';
  const fromEnv = process.env[envName] || '';
  const fallback = process.env.LPD_OAUTH_TOKEN || '';
  const token = String(backend.token || fromEnv || fallback).trim();
  if (!token) {
    throw new Error(
      `missing token: set ${envName} (or LPD_OAUTH_TOKEN) in the environment`,
    );
  }
  return token;
}

function apiBase(backend: BackendConfig): string {
  return (backend.apiUrl || DEFAULT_API_URL).replace(/\/+$/, '');
}

function mcpUrl(backend: BackendConfig): string {
  return backend.mcpUrl || DEFAULT_MCP_URL;
}

async function stampApi(backend: BackendConfig, input: StampInput): Promise<StampOutcome> {
  const token = resolveToken(backend);
  const payload = {
    files: [
      {
        fileName: input.fileName,
        fileSize: input.fileSize,
        ...(input.useEidas ? { sha256: input.sha256 } : { keccak256: input.keccak256 }),
      },
    ],
    useEidas: input.useEidas,
    projectName: input.projectName,
  };

  const res = await fetch(`${apiBase(backend)}/api/b2b/stamp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(backend.timeoutMs || 60000),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || data.error || `backend HTTP ${res.status}`);
  }

  const result = Array.isArray(data.results) ? data.results[0] : null;
  return {
    response: data,
    batchId: data.batchId,
    status: data.status,
    assurance: data.assurance,
    txHash: result?.polygon?.txHash || undefined,
    explorerUrl: result?.polygon?.explorerUrl || undefined,
    jws: data.agent?.sig || data.jws || undefined,
    agentId: data.agent?.id || undefined,
  };
}

function parseMcpText(text: string): StampOutcome {
  const match = (re: RegExp): string | undefined => {
    const m = text.match(re);
    return m ? m[1] : undefined;
  };
  const jwsMatch = text.match(/Agent proof \(JWS\)\r?\n([A-Za-z0-9._-]+)/);
  return {
    response: { mcpText: text },
    batchId: match(/Batch ID:\s*(\S+)/),
    status: match(/Status:\s*(\S+)/),
    assurance: match(/Assurance:\s*(\S+)/),
    agentId: match(/Agent:\s*(\S+)/),
    txHash: match(/Tx:\s*(\S+)/),
    explorerUrl: match(/Link:\s*(\S+)/),
    verifyUrl: match(/Verify:\s*(\S+)/),
    jws: jwsMatch ? jwsMatch[1] : undefined,
  };
}

async function stampMcp(backend: BackendConfig, input: StampInput): Promise<StampOutcome> {
  const token = resolveToken(backend);
  const client = new Client({ name: 'lpd-autonomous-evidence-log-cli', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl(backend)), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}` },
    },
  });

  try {
    await client.connect(transport);
    const result: any = await client.callTool({
      name: 'lpd_stamp',
      arguments: {
        hash: input.useEidas ? input.sha256 : input.keccak256,
        fileName: input.fileName,
        fileSize: input.fileSize,
        mode: input.useEidas ? 'eidas' : 'blockchain',
        projectName: input.projectName,
      },
    });

    const text = (result.content || [])
      .filter((item: any) => item.type === 'text')
      .map((item: any) => item.text)
      .join('\n');

    if (result.isError) {
      throw new Error(text || 'MCP stamp failed');
    }
    return parseMcpText(text);
  } finally {
    try {
      await (client as any).close?.();
    } catch {
      // Ignore close errors.
    }
  }
}

export async function stampBatch(
  backend: BackendConfig,
  input: StampInput,
): Promise<StampOutcome> {
  if (backend.mode === 'api') return stampApi(backend, input);
  return stampMcp(backend, input);
}

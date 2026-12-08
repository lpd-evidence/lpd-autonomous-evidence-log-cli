export type BackendMode = 'api' | 'mcp';

export interface BackendConfig {
  mode: BackendMode;
  apiUrl: string;
  mcpUrl: string;
  tokenEnv: string;
  token?: string;
  timeoutMs: number;
}

export interface MonitorConfig {
  name: string;
  source: string;
  intervalSeconds: number;
  batchBytes: number;
  projectName: string;
  useEidas: boolean;
  enabled: boolean;
}

export interface Config {
  dataDir: string;
  backend: BackendConfig;
  monitors: MonitorConfig[];
}

export interface MonitorState {
  offset: number;
  inode: number;
  chain: string;
  lastRun: string | null;
  lastError: string | null;
  lastEvidenceId: string | null;
}

export interface State {
  monitors: Record<string, MonitorState>;
}

export interface EvidenceRecord {
  id: string;
  monitor: string;
  source: string;
  createdAt: string;
  from: number;
  to: number;
  bytes: number;
  sha256: string;
  keccak256: string;
  chain: string;
  projectName: string;
  useEidas: boolean;
  backend: BackendMode;
  fileName: string;
  response: unknown;
  batchId?: string;
  status?: string;
  assurance?: string;
  txHash?: string;
  explorerUrl?: string;
  verifyUrl?: string;
  jws?: string;
  agentId?: string;
  dryRun?: boolean;
}

export interface StampOutcome {
  response: unknown;
  batchId?: string;
  status?: string;
  assurance?: string;
  txHash?: string;
  explorerUrl?: string;
  verifyUrl?: string;
  jws?: string;
  agentId?: string;
}

export interface StampInput {
  fileName: string;
  fileSize: number;
  sha256: string;
  keccak256: string;
  useEidas: boolean;
  projectName: string;
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BackendConfig, Config, MonitorConfig } from './types.js';

const DEFAULT_API_URL = 'https://lpd-stamps.laprueba.digital';
const DEFAULT_MCP_URL = 'https://mcp-api.laprueba.digital/mcp';
const DEFAULT_TOKEN_ENV = 'LPD_API_KEY';

export function defaultBackend(): BackendConfig {
  return {
    mode: 'mcp',
    apiUrl: DEFAULT_API_URL,
    mcpUrl: DEFAULT_MCP_URL,
    tokenEnv: DEFAULT_TOKEN_ENV,
    timeoutMs: 60000,
  };
}

export function defaultConfig(): Config {
  return {
    dataDir: path.resolve('./data'),
    backend: defaultBackend(),
    monitors: [],
  };
}

function normalizeMonitor(raw: any, index: number, baseDir: string): MonitorConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`monitor ${index + 1}: invalid object`);
  }
  const name = String(raw.name || '').trim();
  if (!name) throw new Error(`monitor ${index + 1}: name is required`);
  const sourceRaw = String(raw.source || '').trim();
  if (!sourceRaw) throw new Error(`monitor ${name}: source is required`);
  const source = path.isAbsolute(sourceRaw) ? sourceRaw : path.resolve(baseDir, sourceRaw);
  const intervalSeconds = Number(raw.intervalSeconds ?? 300);
  if (!Number.isFinite(intervalSeconds) || intervalSeconds < 10) {
    throw new Error(`monitor ${name}: intervalSeconds must be >= 10`);
  }
  const batchBytes = Number(raw.batchBytes ?? 1048576);
  if (!Number.isFinite(batchBytes) || batchBytes < 1024) {
    throw new Error(`monitor ${name}: batchBytes must be >= 1024`);
  }
  return {
    name,
    source,
    intervalSeconds: Math.floor(intervalSeconds),
    batchBytes: Math.floor(batchBytes),
    projectName: String(raw.projectName || name),
    useEidas: raw.useEidas === true,
    enabled: raw.enabled !== false,
  };
}

export function loadConfig(configPath: string): Config {
  const absolute = path.resolve(configPath);
  if (!existsSync(absolute)) {
    throw new Error(`config not found: ${absolute}`);
  }
  const parsed = JSON.parse(readFileSync(absolute, 'utf8'));
  const baseDir = path.dirname(absolute);
  const backendRaw = parsed.backend && typeof parsed.backend === 'object' ? parsed.backend : {};
  const backend: BackendConfig = {
    ...defaultBackend(),
    ...backendRaw,
    mode: backendRaw.mode === 'api' ? 'api' : 'mcp',
    tokenEnv: String(backendRaw.tokenEnv || backendRaw.apiKeyEnv || DEFAULT_TOKEN_ENV),
    token: backendRaw.token || backendRaw.apiKey || '',
    timeoutMs: Number(backendRaw.timeoutMs ?? 60000),
    apiUrl: String(backendRaw.apiUrl || DEFAULT_API_URL).replace(/\/+$/, ''),
    mcpUrl: String(backendRaw.mcpUrl || DEFAULT_MCP_URL),
  };
  const monitorsRaw = Array.isArray(parsed.monitors) ? parsed.monitors : [];
  const monitors = monitorsRaw.map((m: any, i: number) => normalizeMonitor(m, i, baseDir));
  const names = new Set<string>();
  for (const monitor of monitors) {
    if (names.has(monitor.name)) throw new Error(`duplicate monitor name: ${monitor.name}`);
    names.add(monitor.name);
  }
  const dataDirRaw = String(parsed.dataDir || './data');
  const dataDir = path.isAbsolute(dataDirRaw) ? dataDirRaw : path.resolve(baseDir, dataDirRaw);
  return { dataDir, backend, monitors };
}

export function saveConfig(configPath: string, config: Config): void {
  const absolute = path.resolve(configPath);
  const body = {
    dataDir: config.dataDir,
    backend: config.backend,
    monitors: config.monitors,
  };
  writeFileSync(absolute, JSON.stringify(body, null, 2) + '\n', { mode: 0o600 });
}

export function ensureDataDir(config: Config): void {
  mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
}

export function findMonitor(config: Config, name: string): MonitorConfig {
  const monitor = config.monitors.find((m) => m.name === name);
  if (!monitor) throw new Error(`monitor not found: ${name}`);
  return monitor;
}

export function replaceMonitor(config: Config, monitor: MonitorConfig): void {
  const index = config.monitors.findIndex((m) => m.name === monitor.name);
  if (index === -1) config.monitors.push(monitor);
  else config.monitors[index] = monitor;
}

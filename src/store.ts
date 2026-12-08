import { existsSync, readFileSync, writeFileSync, renameSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import type { EvidenceRecord, State } from './types.js';

export function statePath(dataDir: string): string {
  return path.join(dataDir, 'state.json');
}

export function evidencePath(dataDir: string): string {
  return path.join(dataDir, 'evidence.jsonl');
}

export function loadState(dataDir: string): State {
  const file = statePath(dataDir);
  if (!existsSync(file)) return { monitors: {} };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.monitors) {
      return { monitors: {} };
    }
    return parsed as State;
  } catch {
    return { monitors: {} };
  }
}

export function saveState(dataDir: string, state: State): void {
  const file = statePath(dataDir);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, file);
}

export function appendEvidence(dataDir: string, record: EvidenceRecord): void {
  appendFileSync(evidencePath(dataDir), JSON.stringify(record) + '\n', { mode: 0o600 });
}

export function listEvidence(
  dataDir: string,
  limit = 50,
  monitor?: string,
): EvidenceRecord[] {
  const file = evidencePath(dataDir);
  if (!existsSync(file)) return [];
  const records: EvidenceRecord[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line) as EvidenceRecord;
      if (monitor && record.monitor !== monitor) continue;
      records.push(record);
    } catch {
      // Ignore malformed lines.
    }
  }
  return records.slice(-limit).reverse();
}

export function findEvidence(dataDir: string, id: string): EvidenceRecord | null {
  const file = evidencePath(dataDir);
  if (!existsSync(file)) return null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line) as EvidenceRecord;
      if (record.id === id) return record;
    } catch {
      // Ignore malformed lines.
    }
  }
  return null;
}

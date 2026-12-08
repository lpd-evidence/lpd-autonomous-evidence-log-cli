import { existsSync, readFileSync, writeFileSync, renameSync, appendFileSync } from 'node:fs';
import path from 'node:path';
export function statePath(dataDir) {
    return path.join(dataDir, 'state.json');
}
export function evidencePath(dataDir) {
    return path.join(dataDir, 'evidence.jsonl');
}
export function loadState(dataDir) {
    const file = statePath(dataDir);
    if (!existsSync(file))
        return { monitors: {} };
    try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || !parsed.monitors) {
            return { monitors: {} };
        }
        return parsed;
    }
    catch {
        return { monitors: {} };
    }
}
export function saveState(dataDir, state) {
    const file = statePath(dataDir);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, file);
}
export function appendEvidence(dataDir, record) {
    appendFileSync(evidencePath(dataDir), JSON.stringify(record) + '\n', { mode: 0o600 });
}
export function listEvidence(dataDir, limit = 50, monitor) {
    const file = evidencePath(dataDir);
    if (!existsSync(file))
        return [];
    const records = [];
    for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim())
            continue;
        try {
            const record = JSON.parse(line);
            if (monitor && record.monitor !== monitor)
                continue;
            records.push(record);
        }
        catch {
            // Ignore malformed lines.
        }
    }
    return records.slice(-limit).reverse();
}
export function findEvidence(dataDir, id) {
    const file = evidencePath(dataDir);
    if (!existsSync(file))
        return null;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim())
            continue;
        try {
            const record = JSON.parse(line);
            if (record.id === id)
                return record;
        }
        catch {
            // Ignore malformed lines.
        }
    }
    return null;
}

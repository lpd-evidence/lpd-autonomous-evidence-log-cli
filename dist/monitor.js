import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { stampBatch } from './backend.js';
import { ensureDataDir, replaceMonitor, saveConfig } from './config.js';
import { chainHash, keccak256Hex, readChunk, sha256Hex } from './hash.js';
import { appendEvidence, loadState, saveState } from './store.js';
export class MonitorRunner {
    configPath;
    config;
    state;
    running = new Set();
    lastAttempt = {};
    timer = null;
    stopped = false;
    constructor(configPath, config) {
        this.configPath = configPath;
        this.config = config;
        ensureDataDir(config);
        this.state = loadState(config.dataDir);
    }
    saveState() {
        saveState(this.config.dataDir, this.state);
    }
    getState(monitor) {
        return (this.state.monitors[monitor.name] || {
            offset: 0,
            inode: 0,
            chain: '',
            lastRun: null,
            lastError: null,
            lastEvidenceId: null,
        });
    }
    record(monitor, fields) {
        return {
            id: randomUUID(),
            monitor: monitor.name,
            source: monitor.source,
            createdAt: new Date().toISOString(),
            from: fields.from,
            to: fields.to,
            bytes: fields.bytes,
            sha256: fields.sha256,
            keccak256: fields.keccak256,
            chain: fields.chain,
            projectName: monitor.projectName,
            useEidas: monitor.useEidas,
            backend: this.config.backend.mode,
            fileName: fields.fileName,
            response: fields.outcome.response,
            batchId: fields.outcome.batchId,
            status: fields.outcome.status,
            assurance: fields.outcome.assurance,
            txHash: fields.outcome.txHash,
            explorerUrl: fields.outcome.explorerUrl,
            verifyUrl: fields.outcome.verifyUrl,
            jws: fields.outcome.jws,
            agentId: fields.outcome.agentId,
            dryRun: fields.dryRun,
        };
    }
    async runMonitor(monitor, dryRun = false) {
        if (this.running.has(monitor.name)) {
            return { monitor: monitor.name, status: 'skipped', error: 'already running' };
        }
        this.running.add(monitor.name);
        try {
            const stat = statSync(monitor.source);
            const previous = this.getState(monitor);
            const chunk = readChunk(monitor.source, previous.offset, monitor.batchBytes, previous.inode || undefined);
            if (chunk.buffer.length === 0) {
                if (chunk.start !== previous.offset || chunk.inode !== previous.inode) {
                    this.state.monitors[monitor.name] = {
                        ...previous,
                        offset: chunk.start,
                        inode: chunk.inode,
                        lastRun: new Date().toISOString(),
                        lastError: null,
                    };
                    this.saveState();
                }
                return { monitor: monitor.name, status: 'skipped' };
            }
            const sha256 = sha256Hex(chunk.buffer);
            const keccak256 = keccak256Hex(chunk.buffer);
            const chain = chainHash(previous.chain, sha256);
            const fileName = `${monitor.name}:${path.basename(monitor.source)}:${chunk.start}-${chunk.end}`;
            let outcome;
            if (dryRun) {
                outcome = { response: { dryRun: true }, assurance: 'DRY_RUN' };
            }
            else {
                outcome = await stampBatch(this.config.backend, {
                    fileName,
                    fileSize: chunk.buffer.length,
                    sha256,
                    keccak256,
                    useEidas: monitor.useEidas,
                    projectName: monitor.projectName,
                });
            }
            const record = this.record(monitor, {
                from: chunk.start,
                to: chunk.end,
                bytes: chunk.buffer.length,
                sha256,
                keccak256,
                chain,
                fileName,
                outcome,
                dryRun,
            });
            appendEvidence(this.config.dataDir, record);
            if (!dryRun) {
                this.state.monitors[monitor.name] = {
                    offset: chunk.end,
                    inode: chunk.inode,
                    chain,
                    lastRun: new Date().toISOString(),
                    lastError: null,
                    lastEvidenceId: record.id,
                };
                this.saveState();
            }
            return { monitor: monitor.name, status: 'stamped', record };
        }
        catch (err) {
            const previous = this.getState(monitor);
            this.state.monitors[monitor.name] = {
                ...previous,
                inode: previous.inode || 0,
                lastRun: new Date().toISOString(),
                lastError: err.message || String(err),
            };
            this.saveState();
            console.error(`[evidence] ${monitor.name}: ${err.message || err}`);
            return { monitor: monitor.name, status: 'error', error: err.message || String(err) };
        }
        finally {
            this.running.delete(monitor.name);
        }
    }
    async runOnce(monitorName, dryRun = false) {
        const monitors = monitorName
            ? this.config.monitors.filter((m) => m.name === monitorName)
            : this.config.monitors.filter((m) => m.enabled);
        if (monitorName && monitors.length === 0) {
            throw new Error(`monitor not found: ${monitorName}`);
        }
        const results = [];
        for (const monitor of monitors) {
            results.push(await this.runMonitor(monitor, dryRun));
        }
        return results;
    }
    startLoop() {
        if (this.timer)
            return;
        this.stopped = false;
        const tick = async () => {
            if (this.stopped)
                return;
            for (const monitor of this.config.monitors) {
                if (!monitor.enabled)
                    continue;
                const last = this.lastAttempt[monitor.name] || 0;
                if (Date.now() - last < monitor.intervalSeconds * 1000)
                    continue;
                this.lastAttempt[monitor.name] = Date.now();
                await this.runMonitor(monitor);
            }
        };
        this.timer = setInterval(() => {
            tick().catch((err) => console.error('[evidence] loop:', err.message || err));
        }, 2000);
        tick().catch((err) => console.error('[evidence] initial loop:', err.message || err));
    }
    async stop() {
        this.stopped = true;
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
    addMonitor(input) {
        const name = String(input.name || '').trim();
        if (!name)
            throw new Error('name is required');
        const sourceRaw = String(input.source || '').trim();
        if (!sourceRaw)
            throw new Error('source is required');
        const source = path.isAbsolute(sourceRaw)
            ? sourceRaw
            : path.resolve(path.dirname(path.resolve(this.configPath)), sourceRaw);
        const intervalSeconds = Number(input.intervalSeconds ?? 300);
        const batchBytes = Number(input.batchBytes ?? 1048576);
        if (!Number.isFinite(intervalSeconds) || intervalSeconds < 10) {
            throw new Error('intervalSeconds must be >= 10');
        }
        if (!Number.isFinite(batchBytes) || batchBytes < 1024) {
            throw new Error('batchBytes must be >= 1024');
        }
        const monitor = {
            name,
            source,
            intervalSeconds: Math.floor(intervalSeconds),
            batchBytes: Math.floor(batchBytes),
            projectName: String(input.projectName || name),
            useEidas: input.useEidas === true,
            enabled: input.enabled !== false,
        };
        replaceMonitor(this.config, monitor);
        if (!this.state.monitors[name]) {
            this.state.monitors[name] = {
                offset: 0,
                inode: 0,
                chain: '',
                lastRun: null,
                lastError: null,
                lastEvidenceId: null,
            };
        }
        saveConfig(this.configPath, this.config);
        this.saveState();
        return monitor;
    }
    setEnabled(name, enabled) {
        const monitor = this.config.monitors.find((m) => m.name === name);
        if (!monitor)
            throw new Error(`monitor not found: ${name}`);
        monitor.enabled = enabled;
        saveConfig(this.configPath, this.config);
        return monitor;
    }
    listMonitors() {
        return this.config.monitors.map((monitor) => ({
            ...monitor,
            state: this.getState(monitor),
        }));
    }
    async stampFile(filePath, options = {}) {
        const source = path.resolve(filePath);
        const stat = statSync(source);
        const buffer = readFileSync(source);
        const sha256 = sha256Hex(buffer);
        const keccak256 = keccak256Hex(buffer);
        const useEidas = options.useEidas === true;
        const projectName = options.projectName || path.basename(source);
        const fileName = path.basename(source);
        let outcome;
        if (options.dryRun) {
            outcome = { response: { dryRun: true }, assurance: 'DRY_RUN' };
        }
        else {
            outcome = await stampBatch(this.config.backend, {
                fileName,
                fileSize: buffer.length,
                sha256,
                keccak256,
                useEidas,
                projectName,
            });
        }
        const record = {
            id: randomUUID(),
            monitor: 'manual',
            source,
            createdAt: new Date().toISOString(),
            from: 0,
            to: stat.size,
            bytes: buffer.length,
            sha256,
            keccak256,
            chain: sha256,
            projectName,
            useEidas,
            backend: this.config.backend.mode,
            fileName,
            response: outcome.response,
            batchId: outcome.batchId,
            status: outcome.status,
            assurance: outcome.assurance,
            txHash: outcome.txHash,
            explorerUrl: outcome.explorerUrl,
            verifyUrl: outcome.verifyUrl,
            jws: outcome.jws,
            agentId: outcome.agentId,
            dryRun: options.dryRun,
        };
        appendEvidence(this.config.dataDir, record);
        return record;
    }
}

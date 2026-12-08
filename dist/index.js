#!/usr/bin/env node
import path from 'node:path';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { defaultBackend, defaultConfig, ensureDataDir, loadConfig, saveConfig, } from './config.js';
import { findEvidence, listEvidence } from './store.js';
import { MonitorRunner } from './monitor.js';
import { startMcpServer } from './mcp-server.js';
const HELP = `LPD Autonomous Evidence Log CLI

Usage:
  lpd-autonomous-evidence-log-cli init [--config PATH] [--force]
  lpd-autonomous-evidence-log-cli run [--config PATH]
  lpd-autonomous-evidence-log-cli serve [--config PATH]
  lpd-autonomous-evidence-log-cli serve-env
  lpd-autonomous-evidence-log-cli once [--config PATH] [--monitor NAME] [--dry-run]
  lpd-autonomous-evidence-log-cli status [--config PATH]
  lpd-autonomous-evidence-log-cli list [--config PATH] [--monitor NAME] [--limit N]
  lpd-autonomous-evidence-log-cli verify <id> [--config PATH]
  lpd-autonomous-evidence-log-cli stamp-file --file PATH [--projectName NAME] [--eidas] [--dry-run] [--config PATH]

Environment:
  LPD_API_KEY        API key, for api and mcp modes
  LPD_OAUTH_TOKEN    OAuth token alternative

Only hashes leave the machine. The log content stays local.
`;
function parseArgs(argv) {
    const command = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'help';
    const rest = command === 'help' ? argv : argv.slice(1);
    const value = (name) => {
        const index = rest.indexOf(name);
        if (index >= 0 && index + 1 < rest.length)
            return rest[index + 1];
        const prefixed = rest.find((arg) => arg.startsWith(`${name}=`));
        return prefixed ? prefixed.slice(name.length + 1) : undefined;
    };
    const has = (name) => rest.includes(name);
    const firstPositional = rest.find((arg) => !arg.startsWith('--'));
    return {
        command,
        configPath: value('--config') || './lpd-evidence.config.json',
        monitor: value('--monitor'),
        dryRun: has('--dry-run'),
        force: has('--force'),
        file: value('--file'),
        projectName: value('--projectName') || value('--project-name'),
        useEidas: has('--eidas'),
        limit: Number(value('--limit') || 20),
        id: firstPositional,
    };
}
function runnerFor(configPath) {
    const config = loadConfig(configPath);
    ensureDataDir(config);
    return new MonitorRunner(configPath, config);
}
function waitForSignal() {
    return new Promise((resolve) => {
        const done = () => resolve();
        process.once('SIGINT', done);
        process.once('SIGTERM', done);
    });
}
function envConfig() {
    const logPathRaw = String(process.env.LPD_EVIDENCE_LOG || '').trim();
    if (!logPathRaw) {
        throw new Error('LPD_EVIDENCE_LOG is required for serve-env');
    }
    const logPath = path.resolve(logPathRaw);
    const dataDir = path.resolve(process.env.LPD_EVIDENCE_DATA || path.join(os.homedir(), '.lpd-evidence'));
    const mode = process.env.LPD_EVIDENCE_BACKEND === 'api' ? 'api' : 'mcp';
    const interval = Number(process.env.LPD_EVIDENCE_INTERVAL || 300);
    const project = process.env.LPD_EVIDENCE_PROJECT || path.basename(logPath);
    const useEidas = String(process.env.LPD_EVIDENCE_EIDAS || '').toLowerCase() === 'true';
    const defaults = defaultBackend();
    const config = {
        dataDir,
        backend: {
            ...defaults,
            mode,
            apiUrl: process.env.LPD_EVIDENCE_API_URL || defaults.apiUrl,
            mcpUrl: process.env.LPD_EVIDENCE_MCP_URL || defaults.mcpUrl,
            tokenEnv: 'LPD_API_KEY',
            timeoutMs: 60000,
        },
        monitors: [
            {
                name: 'log',
                source: logPath,
                intervalSeconds: Math.max(10, Math.floor(interval || 300)),
                batchBytes: 1048576,
                projectName: project,
                useEidas,
                enabled: true,
            },
        ],
    };
    ensureDataDir(config);
    const configPath = path.join(dataDir, 'config.json');
    if (existsSync(configPath)) {
        const existing = loadConfig(configPath);
        const index = existing.monitors.findIndex((monitor) => monitor.name === 'log');
        if (index === -1)
            existing.monitors.push(config.monitors[0]);
        else
            existing.monitors[index] = config.monitors[0];
        existing.backend = config.backend;
        existing.dataDir = config.dataDir;
        saveConfig(configPath, existing);
        return { config: existing, configPath };
    }
    saveConfig(configPath, config);
    return { config, configPath };
}
async function runServe(runner) {
    runner.startLoop();
    const server = await startMcpServer(runner);
    console.error(`[evidence] serving MCP on stdio, ${runner.config.monitors.length} monitor(s), backend=${runner.config.backend.mode}`);
    await waitForSignal();
    await runner.stop();
    await server.close();
}
async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.command === 'help' || args.command === '--help' || args.command === '-h') {
        process.stdout.write(HELP);
        return;
    }
    if (args.command === 'init') {
        const configPath = path.resolve(args.configPath);
        if (existsSync(configPath) && !args.force) {
            throw new Error(`config already exists: ${configPath} (use --force)`);
        }
        const config = defaultConfig();
        config.dataDir = path.resolve(path.dirname(configPath), './data');
        saveConfig(configPath, config);
        ensureDataDir(config);
        process.stdout.write(`config: ${configPath}\ndata:   ${config.dataDir}\n`);
        return;
    }
    if (args.command === 'run') {
        const runner = runnerFor(args.configPath);
        runner.startLoop();
        console.error(`[evidence] running ${runner.config.monitors.length} monitor(s), backend=${runner.config.backend.mode}`);
        await waitForSignal();
        await runner.stop();
        return;
    }
    if (args.command === 'serve') {
        await runServe(runnerFor(args.configPath));
        return;
    }
    if (args.command === 'serve-env') {
        const { config, configPath } = envConfig();
        await runServe(new MonitorRunner(configPath, config));
        return;
    }
    if (args.command === 'once') {
        const runner = runnerFor(args.configPath);
        const results = await runner.runOnce(args.monitor, args.dryRun);
        process.stdout.write(JSON.stringify(results, null, 2) + '\n');
        return;
    }
    if (args.command === 'status') {
        const runner = runnerFor(args.configPath);
        process.stdout.write(JSON.stringify({
            config: args.configPath,
            dataDir: runner.config.dataDir,
            backend: runner.config.backend.mode,
            monitors: runner.listMonitors(),
        }, null, 2) + '\n');
        return;
    }
    if (args.command === 'list') {
        const runner = runnerFor(args.configPath);
        const evidence = listEvidence(runner.config.dataDir, args.limit, args.monitor);
        process.stdout.write(JSON.stringify(evidence, null, 2) + '\n');
        return;
    }
    if (args.command === 'verify') {
        const runner = runnerFor(args.configPath);
        if (!args.id)
            throw new Error('missing evidence id');
        const record = findEvidence(runner.config.dataDir, args.id);
        if (!record)
            throw new Error(`evidence not found: ${args.id}`);
        process.stdout.write(JSON.stringify(record, null, 2) + '\n');
        return;
    }
    if (args.command === 'stamp-file') {
        if (!args.file)
            throw new Error('missing --file PATH');
        const runner = runnerFor(args.configPath);
        const record = await runner.stampFile(args.file, {
            projectName: args.projectName,
            useEidas: args.useEidas,
            dryRun: args.dryRun,
        });
        process.stdout.write(JSON.stringify(record, null, 2) + '\n');
        return;
    }
    throw new Error(`unknown command: ${args.command}`);
}
main().catch((err) => {
    console.error(`[evidence] ${err.message || err}`);
    process.exitCode = 1;
});

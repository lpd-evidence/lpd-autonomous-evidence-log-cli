import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { findEvidence, listEvidence } from './store.js';
import type { MonitorRunner } from './monitor.js';

function text(value: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
    isError,
  };
}

function errorText(message: string) {
  return text({ success: false, error: message }, true);
}

export async function startMcpServer(runner: MonitorRunner): Promise<McpServer> {
  const server = new McpServer({
    name: 'LPD Autonomous Evidence Log CLI',
    version: '0.1.0',
  });

  server.tool(
    'lpd_monitor_create',
    'Create or update a local log monitor. The agent batches the file, hashes each batch and seals it with LPD on the interval.',
    {
      name: z.string().describe('Monitor name, unique.'),
      source: z.string().describe('Local file path, absolute or relative to the config.'),
      intervalSeconds: z.number().int().min(10).optional().describe('Interval in seconds. Default 300.'),
      batchBytes: z.number().int().min(1024).optional().describe('Max bytes per seal. Default 1 MiB.'),
      projectName: z.string().optional().describe('Project name shown in LPD.'),
      useEidas: z.boolean().optional().describe('Use eIDAS timestamp instead of Polygon.'),
      enabled: z.boolean().optional().describe('Whether the monitor runs. Default true.'),
    },
    async (args: any) => {
      try {
        const monitor = runner.addMonitor(args);
        return text({ success: true, monitor });
      } catch (err: any) {
        return errorText(err.message || String(err));
      }
    },
  );

  server.tool(
    'lpd_monitor_list',
    'List local monitors with their state: offset, chain, last run and last error.',
    {},
    async () => text({ success: true, monitors: runner.listMonitors() }),
  );

  server.tool(
    'lpd_monitor_pause',
    'Pause a local monitor. It stops sealing until resumed.',
    { name: z.string() },
    async (args: any) => {
      try {
        const monitor = runner.setEnabled(args.name, false);
        return text({ success: true, monitor });
      } catch (err: any) {
        return errorText(err.message || String(err));
      }
    },
  );

  server.tool(
    'lpd_monitor_resume',
    'Resume a paused local monitor.',
    { name: z.string() },
    async (args: any) => {
      try {
        const monitor = runner.setEnabled(args.name, true);
        return text({ success: true, monitor });
      } catch (err: any) {
        return errorText(err.message || String(err));
      }
    },
  );

  server.tool(
    'lpd_evidence_list',
    'List recent LPD evidence records stored locally.',
    {
      monitor: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    async (args: any) =>
      text({
        success: true,
        evidence: listEvidence(runner.config.dataDir, args.limit || 20, args.monitor),
      }),
  );

  server.tool(
    'lpd_evidence_verify',
    'Show one local evidence record and its verification URL.',
    { id: z.string() },
    async (args: any) => {
      const record = findEvidence(runner.config.dataDir, args.id);
      if (!record) return errorText(`evidence not found: ${args.id}`);
      return text({ success: true, evidence: record });
    },
  );

  server.tool(
    'lpd_stamp_file',
    'Hash and seal one local file immediately. Only the hash is sent to LPD. Useful for conversation exports and one-off logs.',
    {
      path: z.string().describe('Local file path.'),
      projectName: z.string().optional(),
      useEidas: z.boolean().optional(),
      dryRun: z.boolean().optional(),
    },
    async (args: any) => {
      try {
        const record = await runner.stampFile(args.path, {
          projectName: args.projectName,
          useEidas: args.useEidas,
          dryRun: args.dryRun,
        });
        return text({ success: true, evidence: record });
      } catch (err: any) {
        return errorText(err.message || String(err));
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[evidence] MCP server on stdio');
  return server;
}

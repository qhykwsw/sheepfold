// 由 Codex 当 MCP 服务起：把一个命令行程序变成一个工具，参数见 codex.ts 的 CommandTool
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { execFile } from 'node:child_process';
import { z } from 'zod';
import type { CommandTool } from './codex';
import { screenshotsIn } from './screenshots';

const tool = JSON.parse(process.argv[2] ?? '') as CommandTool;

function run(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(tool.command, args, { maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
      const exit = error ? `（退出码 ${String(error.code ?? error.signal ?? '?')}）` : '';
      resolve([stdout.trim(), stderr.trim(), exit].filter(Boolean).join('\n'));
    });
  });
}

// 模型可能一次发来几个调用，排队一个一个做
let queue: Promise<unknown> = Promise.resolve();

const server = new McpServer({ name: tool.name, version: '1.0.0' });
server.registerTool(
  tool.name,
  {
    description: tool.description,
    inputSchema: { args: z.array(z.string()).describe('子命令和它的参数，一个元素一个') },
  },
  async ({ args }) => {
    const turn = queue.then(() => run(args));
    queue = turn;
    const text = await turn;
    const images = await screenshotsIn(text, process.cwd());
    return {
      content: [
        { type: 'text', text: text || '（没有输出）' },
        ...images.map((data) => ({ type: 'image' as const, data, mimeType: 'image/jpeg' })),
      ],
    };
  },
);
await server.connect(new StdioServerTransport());

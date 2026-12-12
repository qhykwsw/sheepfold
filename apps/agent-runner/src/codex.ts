import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AgentModel } from './models';

// 交给 agent 的一个命令行程序，在沙箱外执行；输出里提到的截图直接附给模型看
export interface CommandTool {
  name: string;
  description: string;
  command: string;
  timeoutSeconds: number;
}

export interface ExecuteInput extends AgentModel {
  cwd: string;
  prompt: string;
  env: Record<string, string>;
  timeoutMs: number;
  // 给了它，agent 就只能靠它做事：自己的命令行只读、断网，也不能联网搜索
  tool?: CommandTool;
}

export interface ExecuteResult {
  lastMessage: string;
  log: string;
  tokens: number | null;
  exitCode: number | null;
  timedOut: boolean;
}

export interface Executor {
  name: string;
  execute(input: ExecuteInput): Promise<ExecuteResult>;
}

const OUTPUT_LIMIT = 2_000;
const NODE_ARGS = ['--import', import.meta.resolve('tsx')];
const TOOL_SERVER = fileURLToPath(new URL('./command-server.ts', import.meta.url));

interface CodexEvent {
  type: string;
  message?: string;
  error?: { message?: string };
  item?: {
    type: string;
    text?: string;
    message?: string;
    command?: string;
    aggregated_output?: string;
    query?: string;
    tool?: string;
    arguments?: unknown;
    result?: { content?: { type: string; text?: string }[] } | null;
    error?: { message?: string } | null;
  };
  usage?: { input_tokens?: number; output_tokens?: number };
}

const config = (key: string, value: unknown) => ['-c', `${key}=${toml(value)}`];

function toml(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toml).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .map(([key, entry]) => `${key}=${toml(entry)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export function codexArgs(input: ExecuteInput): string[] {
  const { tool } = input;
  const access = tool
    ? [
        ...['--sandbox', 'read-only'],
        ...config('web_search', 'disabled'),
        ...config(`mcp_servers.${tool.name}`, {
          command: process.execPath,
          args: [...NODE_ARGS, TOOL_SERVER, JSON.stringify(tool)],
          cwd: input.cwd,
          env: input.env,
          tool_timeout_sec: tool.timeoutSeconds,
          default_tools_approval_mode: 'approve',
        }),
      ]
    : [
        ...['--sandbox', 'workspace-write'],
        ...config('sandbox_workspace_write.network_access', true),
        ...config('web_search', 'live'),
      ];
  return [
    'exec',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--skip-git-repo-check',
    ...['--cd', input.cwd],
    ...['--model', input.model],
    ...config('model_reasoning_effort', input.effort),
    ...config('approval_policy', 'never'),
    ...access,
    '-',
  ];
}

// 模型走运行机上 codex login 的登录，和人手开的 Codex 共用一份额度
export function createCodexExecutor(): Executor {
  return {
    name: 'codex',
    async execute(input) {
      const { events, exitCode, timedOut } = await runCodex(codexArgs(input), input);
      return { ...summarize(events), exitCode, timedOut };
    },
  };
}

function runCodex(
  args: string[],
  input: ExecuteInput,
): Promise<{ events: CodexEvent[]; exitCode: number | null; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn('codex', args, {
      cwd: input.cwd,
      env: { ...process.env, ...input.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const events: CodexEvent[] = [];
    let buffer = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        try {
          events.push(JSON.parse(line) as CodexEvent);
        } catch {
          // 非 JSON 的输出忽略
        }
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4_000);
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, input.timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (timedOut) events.push({ type: 'error', message: '到了时限，被结束' });
      else if (signal) events.push({ type: 'error', message: `被终止：${signal}` });
      if (code !== 0 && stderr) events.push({ type: 'error', message: stderr });
      resolve({ events, exitCode: code, timedOut });
    });
    child.stdin.end(input.prompt);
  });
}

const shorten = (text: string) =>
  text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}\n…（已截断）` : text;

export function summarize(
  events: readonly CodexEvent[],
): Pick<ExecuteResult, 'lastMessage' | 'log' | 'tokens'> {
  const lines: string[] = [];
  let lastMessage = '';
  let tokens: number | null = null;
  for (const { type, item, usage, message, error } of events) {
    if (type === 'turn.completed' && usage)
      tokens = (tokens ?? 0) + (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0);
    else if (type === 'turn.failed' || type === 'error')
      lines.push(`! ${message ?? error?.message ?? '出错，没有给原因'}`);
    if (type !== 'item.completed' || !item) continue;
    if (item.type === 'agent_message' && item.text) {
      lastMessage = item.text.trim();
      lines.push(`> ${item.text}`);
    } else if (item.type === 'command_execution')
      lines.push(`$ ${item.command ?? '?'}`, shorten((item.aggregated_output ?? '').trim()));
    else if (item.type === 'web_search') lines.push(`? ${item.query ?? ''}`);
    else if (item.type === 'mcp_tool_call') {
      const output = (item.result?.content ?? []).map((part) => part.text ?? `[${part.type}]`);
      lines.push(
        `$ ${item.tool ?? '?'} ${JSON.stringify(item.arguments ?? {})}`,
        shorten([...output, item.error?.message ?? ''].join('\n').trim()),
      );
    } else if (item.type === 'error' && item.message) lines.push(`! ${item.message}`);
  }
  return { lastMessage, log: lines.filter(Boolean).join('\n'), tokens };
}

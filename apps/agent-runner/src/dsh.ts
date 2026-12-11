import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface ExecuteInput {
  cwd: string;
  prompt: string;
  env: Record<string, string>;
  timeoutMs: number;
  browse?: boolean;
}

interface ExecuteResult {
  lastMessage: string;
  log: string;
  tokens: number | null;
  exitCode: number | null;
  timedOut: boolean;
}

export interface Executor {
  name: string;
  model: string;
  execute(input: ExecuteInput): Promise<ExecuteResult>;
}

const OUTPUT_LIMIT = 2_000;

// dsh 的 DeepSeek 适配器从这个环境变量取密钥
const API_KEY_ENV = 'DEEPSEEK_API_KEY';

interface DshEvent {
  type: string;
  text?: string;
  message?: string;
  tool?: string;
  input?: { command?: string } & Record<string, unknown>;
  result?: unknown;
  usage?: { totalTokens?: number };
}

// dsh 默认不重试断流和残缺的返回，经网关的长任务一断，整次运行就没有汇报了
const RETRYABLE_CODES = [
  'EMPTY_RESPONSE',
  'RATE_LIMIT',
  'SERVER',
  'TIMEOUT',
  'TRANSPORT',
  'STREAM_CLOSED',
  'MALFORMED_RESPONSE',
];

function patch(baseUrl: string, model: string): string {
  return [
    '- id: llm-deepseek',
    '  config:',
    `    apiKeyEnv: ${API_KEY_ENV}`,
    `    baseURL: ${JSON.stringify(baseUrl)}`,
    '    retryPolicy:',
    '      mode: normal',
    '      maxRetries: 5',
    `      retryableCodes: [${RETRYABLE_CODES.join(', ')}]`,
    '- id: agent-default-model',
    '  config:',
    '    provider: deepseek-official',
    `    model: ${JSON.stringify(model)}`,
    '- id: tool-web',
    '  disabled: true',
    '- id: session-log-deepseek',
    '  disabled: true',
    '- id: plugin-package-inventory-deepseek',
    '  disabled: true',
    '- id: session-telemetry-otel',
    '  config:',
    '    mode: DISABLED',
    '',
  ].join('\n');
}

const BROWSE_DISABLED = [
  'tool-goal',
  'tool-working-directory',
  'tool-web',
  'web-fetch-http',
  'web-search-deepseek',
  'tool-subagent',
  'tool-subagent-fork',
  'tool-subagent-control',
  'tool-agent-team',
  'tool-skill',
  'tool-workflow',
  'tool-jobs',
  'session-log-deepseek',
  'plugin-package-inventory-deepseek',
];

// 声明模型能看图，它才用得上 read_image；./jd 节奏最长要一分钟多，命令时限放到 3 分钟
function browsePatch(gatewayBaseUrl: string, model: string): string {
  return [
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      gateway:',
    '        displayName: LLM 网关',
    '        api: openai-completions',
    `        baseURL: ${JSON.stringify(gatewayBaseUrl)}`,
    `        apiKeyEnv: ${API_KEY_ENV}`,
    '        models:',
    `          - id: ${JSON.stringify(model)}`,
    '            input: [text, image]',
    '            contextWindow: 1000000',
    '            maxTokens: 32000',
    '- id: agent-default-model',
    '  config:',
    '    provider: gateway',
    `    model: ${JSON.stringify(model)}`,
    '- id: agent-instructions',
    '  config:',
    '    maxBytes: 65536',
    '    projectRootMarkers: [.sheepfold-session]',
    '- id: sandbox',
    '  config:',
    '    runnerCommand: [bwrap, --unshare-net]',
    '    runnerFailureSignatures: ["bwrap:"]',
    '- id: bash-sandbox',
    '  config:',
    '    timeoutMs: 180000',
    '- id: tool-bash',
    '  config:',
    '    enableRunInBackground: false',
    '    promoteOnTimeout: false',
    '- id: tool-fs',
    '  config:',
    '    write: false',
    '    edit: false',
    '    applyPatch: false',
    '- id: session-telemetry-otel',
    '  config:',
    '    mode: DISABLED',
    ...BROWSE_DISABLED.flatMap((id) => [`- id: ${id}`, '  disabled: true']),
    '',
  ].join('\n');
}

// dsh 会读启动目录下的 .env，见到代理变量或 DSH_ 开头的变量就拒绝启动，所以工作目录里不能有 .env
export function createDshExecutor(options: {
  model: string;
  baseUrl: string;
  apiKey: () => Promise<string>;
  gatewayBaseUrl?: string;
}): Executor {
  return {
    name: 'dsh',
    model: options.model,
    async execute(input) {
      const dir = await mkdtemp(join(tmpdir(), 'sheepfold-dsh-'));
      const patchFile = join(dir, 'patch.yml');
      if (input.browse && !options.gatewayBaseUrl) {
        throw new Error('没配 LLM_BASE_URL，截图式采价的模型没有可用的接口');
      }
      await writeFile(
        patchFile,
        input.browse
          ? browsePatch(options.gatewayBaseUrl!, options.model)
          : patch(options.baseUrl, options.model),
      );
      const args = [
        '--patch',
        patchFile,
        '--profile',
        'headless',
        '--json',
        '--permission-mode',
        'workspace-write',
        '--approval-policy',
        'never',
        // 沙箱里的 /tmp 默认每条命令各是各的，加进来临时文件才能跨命令保留
        ...(input.browse ? [] : ['--add-dir', await realpath(tmpdir())]),
        '-',
      ];
      try {
        const env = {
          ...input.env,
          DSH_HOME: join(dir, 'home'),
          [API_KEY_ENV]: await options.apiKey(),
        };
        const { events, exitCode, timedOut } = await runDsh(args, { ...input, env });
        const final = events.findLast((event) => event.type === 'final');
        return {
          lastMessage: (final?.text ?? '').trim(),
          ...summarize(events),
          exitCode,
          timedOut,
        };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

function runDsh(
  args: string[],
  input: ExecuteInput,
): Promise<{ events: DshEvent[]; exitCode: number | null; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn('dsh', args, {
      cwd: input.cwd,
      env: { ...process.env, ...input.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const events: DshEvent[] = [];
    let buffer = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        try {
          events.push(JSON.parse(line) as DshEvent);
        } catch {
          // 非 JSON 的输出忽略
        }
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4_000);
    });
    let timedOut = false;
    // dsh 收到 SIGTERM 会自己收尾、以退出码 0 退出，光看退出码和信号分不出是到点被结束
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

function summarize(events: DshEvent[]): { log: string; tokens: number | null } {
  const lines: string[] = [];
  let tokens: number | null = null;
  for (const event of events) {
    if (event.type === 'status' && event.usage?.totalTokens !== undefined) {
      tokens = (tokens ?? 0) + event.usage.totalTokens;
    } else if (event.type === 'tool_call') {
      lines.push(
        `$ ${event.input?.command ?? `${event.tool ?? '?'} ${JSON.stringify(event.input ?? {})}`}`,
      );
    } else if (event.type === 'tool_result') {
      const output = (
        typeof event.result === 'string' ? event.result : JSON.stringify(event.result ?? '')
      ).trim();
      lines.push(
        output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n…（已截断）` : output,
      );
    } else if (event.type === 'text' && event.text) {
      lines.push(`> ${event.text}`);
    } else if (event.type === 'error' && event.message) {
      lines.push(`! ${event.message}`);
    }
  }
  return { log: lines.filter(Boolean).join('\n'), tokens };
}

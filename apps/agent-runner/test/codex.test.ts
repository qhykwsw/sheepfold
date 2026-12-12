import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codexArgs, summarize, type ExecuteInput } from '../src/codex';
import { screenshotsIn } from '../src/screenshots';

const input: ExecuteInput = {
  model: 'gpt-6.2-sol',
  effort: 'low',
  cwd: '/tmp/run',
  prompt: '巡检',
  env: { SHEEPFOLD_AGENT_RUN_ID: '7' },
  timeoutMs: 1,
};

describe('codex 的启动参数', () => {
  it('平时能写工作目录、能联网', () => {
    const args = codexArgs(input);
    expect(args).toContain('workspace-write');
    expect(args).toContain('sandbox_workspace_write.network_access=true');
    expect(args).toContain('web_search="live"');
    expect(args).toContain('model_reasoning_effort="low"');
  });

  it('给了命令工具时，自己的命令行只读断网，也不联网搜索', () => {
    const args = codexArgs({
      ...input,
      tool: {
        name: 'screen',
        description: '说明',
        command: '/tmp/run/screen',
        timeoutSeconds: 180,
      },
    });
    expect(args).toContain('read-only');
    expect(args).toContain('web_search="disabled"');
    expect(args.join(' ')).not.toContain('network_access');
    const server = args.find((arg) => arg.startsWith('mcp_servers.screen='));
    expect(server).toContain('tool_timeout_sec=180');
    expect(server).toContain('env={SHEEPFOLD_AGENT_RUN_ID="7"}');
  });
});

it('从事件流里取最后一条发言、执行记录和用量', () => {
  const result = summarize([
    { type: 'item.completed', item: { type: 'agent_message', text: '先看看' } },
    {
      type: 'item.completed',
      item: { type: 'command_execution', command: 'date', aggregated_output: '23:00\n' },
    },
    {
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        tool: 'screen',
        arguments: { args: ['status'] },
        result: { content: [{ type: 'text', text: '还剩 2 件' }, { type: 'image' }] },
      },
    },
    { type: 'item.completed', item: { type: 'agent_message', text: ' {"outcome": "updated"} ' } },
    { type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 20 } },
  ]);
  expect(result.lastMessage).toBe('{"outcome": "updated"}');
  expect(result.tokens).toBe(120);
  expect(result.log).toBe(
    '> 先看看\n$ date\n23:00\n$ screen {"args":["status"]}\n还剩 2 件\n[image]\n>  {"outcome": "updated"} ',
  );
});

describe('从输出里找截图', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sheepfold-shots-'));
    await mkdir(join(dir, 'shots'));
    await writeFile(join(dir, 'shots/001-shot.jpg'), 'one');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('附上提到的截图，同一张只附一次，不存在的跳过', async () => {
    const path = join(dir, 'shots/001-shot.jpg');
    expect(await screenshotsIn(`截图：${path}\n再看 ${path}，没有 shots/009-x.jpg`, dir)).toEqual([
      Buffer.from('one').toString('base64'),
    ]);
  });

  it('目录外面的不读，链接出去的也不读', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'sheepfold-outside-'));
    await writeFile(join(outside, 'secret.jpg'), 'x');
    await symlink(join(outside, 'secret.jpg'), join(dir, 'link.jpg'));
    expect(await screenshotsIn(`${outside}/secret.jpg ${dir}/link.jpg`, dir)).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });
});

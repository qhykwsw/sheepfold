import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatgptChat, type ChatRequest } from '../src/chat';
import { chatgptAccessToken } from '../src/chatgpt';
import { LlmGatewayError, LlmQuotaError } from '../src/gateway';

const QUOTA = 'subscription_sharing_usage_limit_exceeded';
const request: ChatRequest = {
  model: 'gpt-6-luna',
  effort: 'none',
  system: '只输出 JSON',
  user: '你好',
  json: true,
};

function replies(...responses: (() => Response)[]) {
  const bodies: unknown[] = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const next = responses.shift();
    if (!next) throw new Error('多发了一次请求');
    return next();
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, bodies };
}

const stream = (...events: { type: string; [key: string]: unknown }[]) =>
  new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const completed = () =>
  stream(
    { type: 'response.output_text.delta', delta: '{"a":' },
    { type: 'response.output_text.delta', delta: '1}' },
    { type: 'response.completed', response: { usage: { input_tokens: 7, output_tokens: 3 } } },
  );
const quotaReply = () =>
  new Response(JSON.stringify({ error: { code: QUOTA, message: 'limit' } }), {
    status: 429,
    headers: { 'content-type': 'application/json', 'x-should-retry': 'false' },
  });

const chat = () =>
  chatgptChat({ accessToken: async () => 'token', baseURL: 'http://plan.test/v1' });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('经 ChatGPT 订阅对话', () => {
  it('流式取回全文和用量，不留存，系统提示词放进 input', async () => {
    const { bodies } = replies(completed);
    expect(await chat()(request)).toEqual({
      value: '{"a":1}',
      usage: { promptTokens: 7, completionTokens: 3 },
    });
    expect(bodies[0]).toMatchObject({
      model: 'gpt-6-luna',
      store: false,
      stream: true,
      reasoning: { effort: 'none' },
      text: { format: { type: 'json_object' } },
      input: [{ role: 'developer' }, { role: 'user' }],
    });
  });

  it('额度用完后 10 分钟内不再发请求，之后再试', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { fetch } = replies(quotaReply, completed);
    const ask = chat();
    await expect(ask(request)).rejects.toBeInstanceOf(LlmQuotaError);
    await expect(ask(request)).rejects.toBeInstanceOf(LlmQuotaError);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect((await ask(request)).value).toBe('{"a":1}');
  });

  it('流开始以后才报额度用完，同样认得出', async () => {
    replies(() =>
      stream({ type: 'response.failed', response: { error: { code: QUOTA, message: 'limit' } } }),
    );
    await expect(chat()(request)).rejects.toBeInstanceOf(LlmQuotaError);
  });

  it('断流算网关故障，没写完算这次请求自己的问题', async () => {
    replies(
      () => stream({ type: 'response.output_text.delta', delta: '{' }),
      () =>
        stream({
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'content_filter' } },
        }),
    );
    const ask = chat();
    await expect(ask(request)).rejects.toBeInstanceOf(LlmGatewayError);
    const incomplete = await ask(request).catch((e: unknown) => e);
    expect(incomplete).not.toBeInstanceOf(LlmGatewayError);
    expect((incomplete as Error).message).toContain('content_filter');
  });
});

describe('ChatGPT 令牌', () => {
  let dir: string;
  let file: string;
  const session = (accessToken: string, expiresAt: number) => ({
    clientId: 'oaiapp_1',
    subject: 'user',
    idToken: 'id',
    accessToken,
    refreshToken: `refresh-${accessToken}`,
    expiresAt,
  });
  const save = (accessToken: string, expiresAt: number) =>
    writeFile(
      file,
      JSON.stringify({ hostId: 'urn:uuid:1', session: session(accessToken, expiresAt) }),
    );
  const hour = () => Date.now() + 3_600_000;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sheepfold-chatgpt-'));
    file = join(dir, 'chatgpt.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('没过期时直接用', async () => {
    await save('now', hour());
    const renew = vi.fn();
    expect(await chatgptAccessToken(file, renew)).toBe('now');
    expect(renew).not.toHaveBeenCalled();
  });

  it('快过期时只刷新一次，同时来的请求都拿到新令牌', async () => {
    await save('old', Date.now() + 60_000);
    const renew = vi.fn(async () => session('new', hour()));
    const tokens = await Promise.all([1, 2, 3].map(() => chatgptAccessToken(file, renew)));
    expect(tokens).toEqual(['new', 'new', 'new']);
    expect(renew).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
      hostId: 'urn:uuid:1',
      session: { refreshToken: 'refresh-new' },
    });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(dir)).toEqual(['chatgpt.json']);
  });

  it('刷新失败时留着原来的登录，锁也放开', async () => {
    await save('old', 0);
    const fail = () => Promise.reject(new LlmGatewayError('刷新失败'));
    await expect(chatgptAccessToken(file, fail)).rejects.toBeInstanceOf(LlmGatewayError);
    expect(await readdir(dir)).toEqual(['chatgpt.json']);
    expect(await chatgptAccessToken(file, async () => session('new', hour()))).toBe('new');
  });

  it('没登录过算网关故障', async () => {
    await expect(chatgptAccessToken(file)).rejects.toBeInstanceOf(LlmGatewayError);
  });
});

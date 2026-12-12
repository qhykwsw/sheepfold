import { APIConnectionError, APIConnectionTimeoutError } from 'openai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gatewayChat, gatewayEmbed } from '../src/chat';
import { createLlm, type LlmCallRecord } from '../src/client';
import { isGatewayFailureMessage } from '@sheepfold/domain';
import { asGatewayError, LlmGatewayError } from '../src/gateway';

// x-should-retry 让 SDK 不做自己的重试，测试不用等退避
function gatewayReplies(status: number, body: unknown) {
  const fetch = vi.fn(
    async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'x-should-retry': 'false' },
      }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function llm(apiKey: string | (() => Promise<string>) = 'test-key') {
  const calls: LlmCallRecord[] = [];
  const gateway = { baseURL: 'http://gateway.test/v1', apiKey };
  const client = createLlm({
    chat: gatewayChat(gateway),
    chatModel: 'chat',
    briefModel: 'chat',
    embed: gatewayEmbed(gateway),
    embeddingModel: 'embedding',
    onCall: (call) => void calls.push(call),
  });
  return { client, calls };
}

const analyze = (client: ReturnType<typeof llm>['client']) =>
  client.analyzeItem({
    itemId: 1,
    sourceName: 'lab',
    sourceType: '官网',
    publishedAt: null,
    title: 'GPT-6 released',
    text: '',
    domains: [],
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LLM 网关故障', () => {
  it.each([
    [504, { error: { message: 'openai_error' } }, '504 openai_error'],
    [502, '<html><h1>502 Bad Gateway</h1></html>', '502 <html>'],
    [429, { error: { message: 'rate limited' } }, '429 rate limited'],
    [401, { error: { message: 'invalid token' } }, '401 invalid token'],
    [402, { error: { message: 'Insufficient Balance' } }, '402 Insufficient Balance'],
  ])('网关返回 %i 时抛 LlmGatewayError，调用记录里带原因', async (status, body, reason) => {
    gatewayReplies(status, body);
    const { client, calls } = llm();
    const error = await client.embed(1, '文本').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayError);
    expect((error as Error).message).toContain(reason);
    expect(calls).toMatchObject([{ purpose: 'embed', status: 'failed' }]);
    expect(calls[0]!.error).toContain(reason);
  });

  it('取不到密钥时不发请求，算网关故障', async () => {
    const fetch = gatewayReplies(200, {});
    const { client } = llm(() => Promise.reject(new Error('没有 LLM 网关密钥：key 不存在或为空')));
    const error = await client.embed(1, '文本').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayError);
    expect((error as Error).message).toContain('没有 LLM 网关密钥');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('连接失败和超时算网关故障', () => {
    expect(asGatewayError(new APIConnectionError({ message: undefined }))).toBeInstanceOf(
      LlmGatewayError,
    );
    expect(asGatewayError(new APIConnectionTimeoutError())).toBeInstanceOf(LlmGatewayError);
  });

  it('请求内容被拒、模型输出不合格不算网关故障', async () => {
    gatewayReplies(400, { error: { message: 'Content Exists Risk' } });
    const rejected = await analyze(llm().client).catch((e: unknown) => e);
    expect(rejected).toBeInstanceOf(Error);
    expect(rejected).not.toBeInstanceOf(LlmGatewayError);

    gatewayReplies(200, { choices: [{ message: { content: '{"language": "en"' } }] });
    const malformed = await analyze(llm().client).catch((e: unknown) => e);
    expect(malformed).toBeInstanceOf(Error);
    expect(malformed).not.toBeInstanceOf(LlmGatewayError);
  });
});

it('网关故障的消息带后台和命令行认的前缀', () => {
  expect(isGatewayFailureMessage(new LlmGatewayError('504 openai_error').message)).toBe(true);
  expect(isGatewayFailureMessage('400 Content Exists Risk')).toBe(false);
});

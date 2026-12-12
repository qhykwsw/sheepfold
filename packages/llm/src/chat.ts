import OpenAI from 'openai';
import { CHATGPT_BASE_URL } from './chatgpt';
import { asGatewayError, LlmGatewayError, LlmQuotaError, responseFailure } from './gateway';

export type Effort = 'none' | 'low' | 'medium' | 'high';

export interface ChatRequest {
  model: string;
  effort: Effort;
  system: string;
  user: string;
  json: boolean;
}

export interface Usage {
  promptTokens: number | null;
  completionTokens: number | null;
}

export type Chat = (request: ChatRequest) => Promise<{ value: string; usage: Usage }>;
export type Embed = (model: string, text: string) => Promise<{ value: number[]; usage: Usage }>;

const TIMEOUT_MS = 120_000;
// 额度用完后隔这么久才再试一次，免得每条资讯都去碰一次壁
const QUOTA_PAUSE_MS = 10 * 60_000;

// 网关上的 DeepSeek 默认会先思考；摘要和翻译用不着，关掉能快约 3 倍
const NO_THINKING = { thinking: { type: 'disabled' } };

type ApiKey = string | (() => Promise<string>);

function openai({ baseURL, apiKey }: { baseURL: string; apiKey: ApiKey }): OpenAI {
  return new OpenAI({
    baseURL,
    // 取不到密钥也是网关故障，和这次请求的内容无关
    apiKey:
      typeof apiKey === 'string'
        ? apiKey
        : () =>
            apiKey().catch((error: unknown) => {
              if (error instanceof LlmGatewayError) throw error;
              throw new LlmGatewayError(error instanceof Error ? error.message : String(error), {
                cause: error,
              });
            }),
    timeout: TIMEOUT_MS,
    maxRetries: 2,
  });
}

// 任何 OpenAI 兼容的接口
export function gatewayChat(config: { baseURL: string; apiKey: ApiKey }): Chat {
  const client = openai(config);
  return async ({ model, system, user, json }) => {
    // thinking 是网关透传给 DeepSeek 的扩展参数，SDK 类型里没有
    const response = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      ...(NO_THINKING as object),
    });
    return {
      value: response.choices[0]?.message.content ?? '',
      usage: {
        promptTokens: response.usage?.prompt_tokens ?? null,
        completionTokens: response.usage?.completion_tokens ?? null,
      },
    };
  };
}

// ChatGPT 订阅：只有 Responses 接口，而且必须流式、不留存
export function chatgptChat(config: {
  accessToken: () => Promise<string>;
  baseURL?: string;
}): Chat {
  const client = openai({
    baseURL: config.baseURL ?? CHATGPT_BASE_URL,
    apiKey: config.accessToken,
  });
  let pausedUntil = 0;

  async function request({ model, effort, system, user, json }: ChatRequest) {
    const stream = await client.responses.create({
      model,
      // json_object 要求 input 里出现 JSON 字样，写在 instructions 里不算，所以系统提示词也放进 input
      input: [
        { role: 'developer', content: system },
        { role: 'user', content: user },
      ],
      reasoning: { effort },
      ...(json ? { text: { format: { type: 'json_object' as const } } } : {}),
      store: false,
      stream: true,
    });
    let value = '';
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') value += event.delta;
      else if (event.type === 'response.failed')
        throw responseFailure(event.response.error?.code, event.response.error?.message);
      else if (event.type === 'error') throw responseFailure(event.code, event.message);
      else if (event.type === 'response.incomplete')
        throw new Error(`模型没有写完：${event.response.incomplete_details?.reason ?? '原因不明'}`);
      else if (event.type === 'response.completed') {
        const { usage } = event.response;
        return {
          value,
          usage: {
            promptTokens: usage?.input_tokens ?? null,
            completionTokens: usage?.output_tokens ?? null,
          },
        };
      }
    }
    throw responseFailure('stream_closed', '连接断开，没有收到完整的返回');
  }

  return async (input) => {
    if (Date.now() < pausedUntil) throw new LlmQuotaError();
    try {
      return await request(input);
    } catch (error) {
      const failure = asGatewayError(error) ?? error;
      if (failure instanceof LlmQuotaError) pausedUntil = Date.now() + QUOTA_PAUSE_MS;
      throw failure;
    }
  };
}

export function gatewayEmbed(config: { baseURL: string; apiKey: ApiKey }): Embed {
  const client = openai(config);
  return async (model, text) => {
    const response = await client.embeddings.create({ model, input: text });
    const vector = response.data[0]?.embedding;
    if (!vector) throw new Error('向量接口没有返回结果');
    return {
      value: vector,
      usage: { promptTokens: response.usage?.prompt_tokens ?? null, completionTokens: null },
    };
  };
}

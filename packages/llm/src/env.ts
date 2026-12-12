import { chatgptChat, gatewayChat, gatewayEmbed, type Chat } from './chat';
import { chatgptAccessToken, chatgptFile } from './chatgpt';
import { createLlm, type Llm, type LlmConfig } from './client';
import { readGatewayKey, requireGatewayKey } from './key';

type Env = NodeJS.ProcessEnv;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

async function chatFromEnv(env: Env): Promise<{ chat: Chat; model: string; brief: string } | null> {
  const login = chatgptFile(env);
  if (login) {
    return {
      chat: chatgptChat({ accessToken: () => chatgptAccessToken(login) }),
      model: 'gpt-6-luna',
      brief: 'gpt-6.3-astra',
    };
  }
  if (!(await readGatewayKey(env))) return null;
  const chat = gatewayChat({
    baseURL: required(env, 'LLM_BASE_URL'),
    apiKey: () => requireGatewayKey(env),
  });
  const model = 'deepseek-flash';
  return { chat, model, brief: env.LLM_CHAT_MODEL || model };
}

// 对话走 ChatGPT 订阅还是 OpenAI 兼容的接口，看配了哪一种；两种都没配时返回 null
export async function llmFromEnv(
  onCall: LlmConfig['onCall'],
  env: Env = process.env,
): Promise<Llm | null> {
  const source = await chatFromEnv(env);
  if (!source) return null;
  const embeddingUrl = env.LLM_EMBEDDING_BASE_URL;
  return createLlm({
    chat: source.chat,
    chatModel: env.LLM_CHAT_MODEL || source.model,
    briefModel: env.LLM_BRIEF_MODEL || source.brief,
    embed: gatewayEmbed(
      embeddingUrl
        ? { baseURL: embeddingUrl, apiKey: env.LLM_EMBEDDING_API_KEY || 'none' }
        : { baseURL: required(env, 'LLM_BASE_URL'), apiKey: () => requireGatewayKey(env) },
    ),
    embeddingModel: env.LLM_EMBEDDING_MODEL || 'text-embedding-v4',
    ...(onCall ? { onCall } : {}),
  });
}

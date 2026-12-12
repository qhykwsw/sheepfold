import { GATEWAY_FAILURE_PREFIX } from '@sheepfold/domain';
import { APIError } from 'openai';

export class LlmGatewayError extends Error {
  override name = 'LlmGatewayError';

  constructor(reason: string, options?: ErrorOptions) {
    super(GATEWAY_FAILURE_PREFIX + reason, options);
  }
}

// 套餐额度用完：和别的网关故障不同，要等几小时到几天才恢复，条目一直留着等
export class LlmQuotaError extends LlmGatewayError {
  override name = 'LlmQuotaError';

  constructor(options?: ErrorOptions) {
    super('ChatGPT 套餐额度用完了，等额度重置后自动继续', options);
  }
}

const QUOTA_CODE = 'subscription_sharing_usage_limit_exceeded';
// 流式返回开始之后才出的故障没有状态码，只有错误码
const GATEWAY_CODES = new Set([
  'server_error',
  'rate_limit_exceeded',
  'stream_closed',
  'subscription_sharing_usage_unavailable',
  'subscription_sharing_user_unavailable',
]);

export function responseFailure(code: string | null | undefined, message?: string): Error {
  if (code === QUOTA_CODE) return new LlmQuotaError();
  const text = [code, message].filter(Boolean).join(' ') || '模型返回失败，没有给原因';
  return code && GATEWAY_CODES.has(code) ? new LlmGatewayError(text) : new Error(text);
}

// 这些状态码和请求内容无关（404 多是模型名或接口地址配错），其余 4xx 是请求内容的问题
function isGatewayStatus(status: number): boolean {
  return [401, 402, 403, 404, 408, 429].includes(status) || status >= 500;
}

export function asGatewayError(error: unknown): LlmGatewayError | null {
  if (error instanceof LlmGatewayError) return error;
  if (!(error instanceof Error)) return null;
  // 取密钥失败时 SDK 会再包一层，原因在 cause 里
  if (error.cause instanceof LlmGatewayError) return error.cause;
  if (error instanceof APIError && error.code === QUOTA_CODE)
    return new LlmQuotaError({ cause: error });
  // 没有状态码的是连接失败和超时
  if (error instanceof APIError && (error.status === undefined || isGatewayStatus(error.status))) {
    return new LlmGatewayError(error.message, { cause: error });
  }
  return null;
}

import { GATEWAY_FAILURE_PREFIX } from '@sheepfold/domain';
import { APIError } from 'openai';

export class LlmGatewayError extends Error {
  override name = 'LlmGatewayError';

  constructor(reason: string, options?: ErrorOptions) {
    super(GATEWAY_FAILURE_PREFIX + reason, options);
  }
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
  // 没有状态码的是连接失败和超时
  if (error instanceof APIError && (error.status === undefined || isGatewayStatus(error.status))) {
    return new LlmGatewayError(error.message, { cause: error });
  }
  return null;
}

import { readFile } from 'node:fs/promises';

const MISSING = new Set(['ENOENT', 'ENOTDIR']);

export function gatewayKeyFile(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.LLM_API_KEY_FILE || null;
}

// 每次都重新读文件：密钥会轮换，进程不重启
export async function readGatewayKey(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const file = gatewayKeyFile(env);
  const fromFile = file
    ? await readFile(file, 'utf8').then(
        (text) => text.trim(),
        (error: NodeJS.ErrnoException) => {
          if (error.code && MISSING.has(error.code)) return '';
          // 只带路径和错误码，不带文件内容
          throw new Error(`读取 LLM 网关密钥文件 ${file} 失败：${error.code ?? error.message}`);
        },
      )
    : '';
  return fromFile || env.LLM_API_KEY?.trim() || null;
}

export async function requireGatewayKey(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const key = await readGatewayKey(env);
  if (!key) {
    const file = gatewayKeyFile(env);
    throw new Error(
      file
        ? `没有 LLM 网关密钥：${file} 不存在或为空，环境变量 LLM_API_KEY 也没设`
        : '没有 LLM 网关密钥：环境变量 LLM_API_KEY 和 LLM_API_KEY_FILE 都没设',
    );
  }
  return key;
}

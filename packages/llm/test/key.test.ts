import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLlm } from '../src/client';
import { readGatewayKey, requireGatewayKey } from '../src/key';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sheepfold-key-'));
  file = join(dir, 'key');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

// 和轮换工具一样：写临时文件再 rename
async function replaceKey(value: string) {
  await writeFile(`${file}.tmp`, value);
  await rename(`${file}.tmp`, file);
}

describe('readGatewayKey', () => {
  it('优先读文件，去掉首尾空白', async () => {
    await writeFile(file, '  file-key\n');
    const env = { LLM_API_KEY_FILE: file, LLM_API_KEY: 'env-key' };
    expect(await readGatewayKey(env)).toBe('file-key');
  });

  it('文件为空时退回 LLM_API_KEY', async () => {
    await writeFile(file, '\n');
    expect(await readGatewayKey({ LLM_API_KEY_FILE: file, LLM_API_KEY: 'llm-key' })).toBe(
      'llm-key',
    );
  });

  it('文件或目录不存在时退回环境变量，都没有时返回 null', async () => {
    const env = { LLM_API_KEY_FILE: join(dir, 'missing', 'key') };
    expect(await readGatewayKey({ ...env, LLM_API_KEY: 'llm-key' })).toBe('llm-key');
    expect(await readGatewayKey(env)).toBeNull();
    await expect(requireGatewayKey(env)).rejects.toThrow('没有 LLM 网关密钥');
  });

  it('没配密钥文件时只用 LLM_API_KEY', async () => {
    expect(await readGatewayKey({ LLM_API_KEY: ' llm-key ' })).toBe('llm-key');
    expect(await readGatewayKey({})).toBeNull();
    await expect(requireGatewayKey({})).rejects.toThrow('LLM_API_KEY_FILE 都没设');
  });

  it('路径读不了（不是文件）时报错，不悄悄退回环境变量', async () => {
    await expect(readGatewayKey({ LLM_API_KEY_FILE: dir, LLM_API_KEY: 'env-key' })).rejects.toThrow(
      'EISDIR',
    );
  });

  it('文件被替换后读到新值', async () => {
    const env = { LLM_API_KEY_FILE: file, LLM_API_KEY: 'env-key' };
    await replaceKey('old-key\n');
    expect(await readGatewayKey(env)).toBe('old-key');
    await replaceKey('new-key\n');
    expect(await readGatewayKey(env)).toBe('new-key');
  });
});

describe('createLlm 的密钥', () => {
  it('同一个客户端在 KEY 轮换后的下一次请求用上新值', async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      seen.push(req.headers.authorization);
      req.resume().on('end', () => {
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            object: 'list',
            data: [{ object: 'embedding', index: 0, embedding: [0.1] }],
            model: 'm',
            usage: { prompt_tokens: 1, total_tokens: 1 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const env = { LLM_API_KEY_FILE: file };
      const llm = createLlm({
        baseURL: `http://127.0.0.1:${port}/v1`,
        apiKey: () => requireGatewayKey(env),
        chatModel: 'chat',
        embeddingModel: 'embed',
      });
      await replaceKey('old-key\n');
      await llm.embed(null, 'a');
      await replaceKey('new-key\n');
      await llm.embed(null, 'b');
      expect(seen).toEqual(['Bearer old-key', 'Bearer new-key']);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

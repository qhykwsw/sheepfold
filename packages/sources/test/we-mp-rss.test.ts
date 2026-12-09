import { describe, expect, it } from 'vitest';
import { checkWechatAuth, refreshWechatFeeds } from '../src/we-mp-rss';

function weMpRss(test: { code: number; message?: string }): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.endsWith('/auth/login')) {
      return Response.json({ code: 0, data: { access_token: 'token' } });
    }
    expect(url).toMatch(/\/weread\/mp\/test$/);
    return Response.json(test);
  };
}

const base = { baseUrl: 'http://we-mp-rss:8001', password: 'pw' };

describe('checkWechatAuth', () => {
  it('按微信读书凭证能否取到公众号最新一篇区分可用和失效', async () => {
    await expect(checkWechatAuth({ ...base, fetch: weMpRss({ code: 0 }) })).resolves.toEqual({
      state: 'ok',
    });
    await expect(
      checkWechatAuth({ ...base, fetch: weMpRss({ code: 400, message: 'Cookie 未配置' }) }),
    ).resolves.toEqual({ state: 'expired', message: 'Cookie 未配置' });
  });

  it('连不上 we-mp-rss 或未配置时给出对应状态', async () => {
    const down: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(checkWechatAuth({ ...base, fetch: down })).resolves.toMatchObject({
      state: 'unreachable',
    });
    await expect(checkWechatAuth({ ...base, password: undefined })).resolves.toEqual({
      state: 'unconfigured',
    });
  });
});

describe('refreshWechatFeeds', () => {
  it('登录后逐个触发更新，两次之间等待，区分开始、过于频繁和失败', async () => {
    const calls: string[] = [];
    const sleeps: number[] = [];
    const codes: Record<string, number> = { a: 0, b: 40402, c: 50001 };
    const results = await refreshWechatFeeds({
      baseUrl: 'http://wemp.test',
      password: 'secret',
      feedIds: ['a', 'b', 'c'],
      intervalMs: 60_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetch: async (input) => {
        const url = new URL(String(input));
        calls.push(url.pathname);
        if (url.pathname.endsWith('/auth/login')) {
          return Response.json({ data: { access_token: 'token' } });
        }
        const id = url.pathname.split('/').at(-1)!;
        return Response.json({ code: codes[id], message: 'err' });
      },
    });
    expect(calls[0]).toBe('/api/v1/wx/auth/login');
    expect(sleeps).toEqual([60_000, 60_000]);
    expect(results.map((r) => r.outcome)).toEqual(['started', 'throttled', 'failed']);
  });
});

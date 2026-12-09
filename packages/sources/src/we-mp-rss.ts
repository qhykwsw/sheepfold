import type { WechatAuthStatus } from '@sheepfold/domain';

interface WechatAuthOptions {
  baseUrl: string | undefined;
  username?: string;
  password: string | undefined;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const api = (baseUrl: string, path: string) => new URL(`/api/v1/wx${path}`, baseUrl).toString();

async function login(options: WechatAuthOptions & { baseUrl: string; password: string }) {
  const request = options.fetch ?? fetch;
  const login = await request(api(options.baseUrl, '/auth/login'), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      username: options.username ?? 'admin',
      password: options.password,
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
  }).then((r) => r.json() as Promise<{ data?: { access_token?: string } }>);
  return login.data?.access_token ?? null;
}

// 不用 we-mp-rss 的「测试连接」：它读书架，凭证照样能采集时也会报登录超时
export async function checkWechatAuth(options: WechatAuthOptions): Promise<WechatAuthStatus> {
  if (!options.baseUrl || !options.password) return { state: 'unconfigured' };
  const request = options.fetch ?? fetch;
  try {
    const token = await login({ ...options, baseUrl: options.baseUrl, password: options.password });
    if (!token)
      return { state: 'unreachable', message: '登录 we-mp-rss 失败，请检查 WEMP_ADMIN_PASSWORD' };

    const result = await request(api(options.baseUrl, '/weread/mp/test'), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    }).then((r) => r.json() as Promise<{ code?: number; message?: string }>);
    return result.code === 0
      ? { state: 'ok' }
      : { state: 'expired', message: result.message ?? '微信读书凭证不可用' };
  } catch (error) {
    return {
      state: 'unreachable',
      message: `无法连接 we-mp-rss：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export interface WechatRefreshResult {
  feedId: string;
  outcome: 'started' | 'throttled' | 'failed';
  message?: string;
}

export async function refreshWechatFeeds(
  options: WechatAuthOptions & {
    feedIds: readonly string[];
    intervalMs: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<WechatRefreshResult[]> {
  if (!options.baseUrl || !options.password)
    throw new Error('未配置 WECHAT_RSS_BASE_URL 或 WEMP_ADMIN_PASSWORD');
  const request = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const token = await login({ ...options, baseUrl: options.baseUrl, password: options.password });
  if (!token) throw new Error('登录 we-mp-rss 失败，请检查 WEMP_ADMIN_PASSWORD');
  const results: WechatRefreshResult[] = [];
  for (const [index, feedId] of options.feedIds.entries()) {
    if (index > 0) await sleep(options.intervalMs);
    try {
      const body = await request(
        api(options.baseUrl, `/mps/update/${encodeURIComponent(feedId)}?start_page=0&end_page=1`),
        {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
        },
      ).then((r) => r.json() as Promise<{ code?: number; message?: string }>);
      const outcome = body.code === 0 ? 'started' : body.code === 40402 ? 'throttled' : 'failed';
      results.push({ feedId, outcome, ...(outcome === 'failed' ? { message: body.message } : {}) });
    } catch (error) {
      results.push({
        feedId,
        outcome: 'failed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

export interface WechatAccountCandidate {
  fakeid: string;
  nickname: string;
  round_head_img?: string;
  signature?: string;
}

// 被限频时 we-mp-rss 也返回空列表，和真没搜到分不出来
export async function searchWechatAccounts(
  options: WechatAuthOptions,
  keyword: string,
): Promise<WechatAccountCandidate[]> {
  if (!options.baseUrl || !options.password)
    throw new Error('未配置 WECHAT_RSS_BASE_URL 或 WEMP_ADMIN_PASSWORD');
  const request = options.fetch ?? fetch;
  const token = await login({ ...options, baseUrl: options.baseUrl, password: options.password });
  if (!token) throw new Error('登录 we-mp-rss 失败，请检查 WEMP_ADMIN_PASSWORD');
  const body = await request(
    api(options.baseUrl, `/mps/search/${encodeURIComponent(keyword)}?limit=5`),
    { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) },
  ).then((r) => r.json() as Promise<{ data?: { list?: WechatAccountCandidate[] } }>);
  return body.data?.list ?? [];
}

export async function subscribeWechatAccount(
  options: WechatAuthOptions,
  candidate: WechatAccountCandidate,
): Promise<string> {
  if (!options.baseUrl || !options.password)
    throw new Error('未配置 WECHAT_RSS_BASE_URL 或 WEMP_ADMIN_PASSWORD');
  const request = options.fetch ?? fetch;
  const token = await login({ ...options, baseUrl: options.baseUrl, password: options.password });
  if (!token) throw new Error('登录 we-mp-rss 失败，请检查 WEMP_ADMIN_PASSWORD');
  const body = await request(api(options.baseUrl, '/mps'), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      mp_name: candidate.nickname,
      mp_id: candidate.fakeid,
      avatar: candidate.round_head_img ?? '',
      mp_cover: candidate.round_head_img ?? '',
      mp_intro: candidate.signature ?? '',
    }),
    signal: AbortSignal.timeout(30_000),
  }).then((r) => r.json() as Promise<{ code?: number; message?: string; data?: { id?: string } }>);
  if (body.code !== 0 || !body.data?.id) throw new Error(`订阅失败：${body.message ?? '未知原因'}`);
  return body.data.id;
}

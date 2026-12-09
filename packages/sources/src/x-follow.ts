import { USER_AGENT } from './http';

// X 网页端公开的应用令牌，所有网页会话共用，不是凭证
const WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const API = 'https://x.com/i/api/1.1';
/** friendships/lookup 一次最多查 100 个账号 */
const LOOKUP_BATCH = 100;

export interface XSession {
  headers: Record<string, string>;
  fetch: typeof fetch;
}

// 第一次请求会被要求 CSRF 令牌，从返回的 ct0 Cookie 里取
export async function createXSession(
  authToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<XSession> {
  const response = await fetchImpl(`${API}/friendships/lookup.json?screen_name=x`, {
    headers: {
      cookie: `auth_token=${authToken}`,
      authorization: `Bearer ${WEB_BEARER}`,
      'user-agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(20_000),
  });
  const ct0 = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0]!)
    .find((cookie) => cookie.startsWith('ct0='))
    ?.slice(4);
  if (!ct0) throw new Error(`X 没有返回 CSRF 令牌（HTTP ${response.status}），Cookie 可能失效了`);
  return {
    fetch: fetchImpl,
    headers: {
      cookie: `auth_token=${authToken}; ct0=${ct0}`,
      authorization: `Bearer ${WEB_BEARER}`,
      'x-csrf-token': ct0,
      'x-twitter-auth-type': 'OAuth2Session',
      'user-agent': USER_AGENT,
    },
  };
}

export async function lookupFollowing(
  session: XSession,
  handles: readonly string[],
): Promise<Set<string>> {
  const following = new Set<string>();
  for (let i = 0; i < handles.length; i += LOOKUP_BATCH) {
    const batch = handles.slice(i, i + LOOKUP_BATCH);
    const response = await session.fetch(
      `${API}/friendships/lookup.json?screen_name=${batch.map(encodeURIComponent).join(',')}`,
      { headers: session.headers, signal: AbortSignal.timeout(20_000) },
    );
    if (!response.ok) throw new Error(`查询关注关系失败：${await errorOf(response)}`);
    const users = (await response.json()) as { screen_name: string; connections: string[] }[];
    for (const user of users) {
      if (user.connections.includes('following')) following.add(user.screen_name.toLowerCase());
    }
  }
  return following;
}

export type FollowResult = { ok: true } | { ok: false; error: string };

export async function followXAccount(session: XSession, handle: string): Promise<FollowResult> {
  const response = await session.fetch(`${API}/friendships/create.json`, {
    method: 'POST',
    headers: { ...session.headers, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ screen_name: handle }),
    signal: AbortSignal.timeout(20_000),
  });
  return response.ok ? { ok: true } : { ok: false, error: await errorOf(response) };
}

async function errorOf(response: Response): Promise<string> {
  const body = await response.text();
  try {
    const { errors } = JSON.parse(body) as { errors?: { code: number; message: string }[] };
    if (errors?.length) return errors.map((e) => `${e.code} ${e.message}`).join('；');
  } catch {
    // 不是 JSON，用原文
  }
  return `HTTP ${response.status} ${body.slice(0, 200)}`;
}

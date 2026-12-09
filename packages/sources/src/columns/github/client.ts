import { setTimeout as sleep } from 'node:timers/promises';
import PQueue from 'p-queue';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpFetch, type FetchContext, type HttpResponse } from '../../http';
import { readJson } from '../competitions/shared';

// 令牌只发给 api.github.com，也不进日志、错误信息和异常
const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const MAX_WAIT_MS = 15 * 60_000;
// 官方文档建议没带 retry-after 的 secondary rate limit 至少等一分钟
const SECONDARY_WAIT_MS = 60_000;
// 搜索接口每分钟最多 30 次
const SEARCH_INTERVAL_MS = 60_000 / 30;

// 取值和响应头 x-ratelimit-resource 一致
type Resource = 'core' | 'search' | 'graphql';

// 同一进程里的调用共用一个令牌的额度，所以记在模块里
const resumeAt = new Map<string, number>();
const searchQueue = new PQueue({ concurrency: 1, intervalCap: 1, interval: SEARCH_INTERVAL_MS });

// 拼进路径前先校验，免得奇怪的名字改变请求的路径
export function repoPath(fullName: string): string {
  const match = fullName.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!match) throw new SourceFetchError('invalid', `不是 owner/repo 形式的仓库名：${fullName}`);
  return `${encodeURIComponent(match[1]!)}/${encodeURIComponent(match[2]!)}`;
}

async function waitUntil(until: number, resource: Resource): Promise<void> {
  const ms = until - Date.now();
  if (ms <= 0) return;
  if (ms > MAX_WAIT_MS) {
    throw new SourceFetchError(
      'http',
      `GitHub ${resource} 额度用完，要 ${Math.ceil(ms / 60_000)} 分钟后才恢复`,
    );
  }
  await sleep(ms);
}

function noteQuota(resource: Resource, headers: Headers): void {
  const reset = Number(headers.get('x-ratelimit-reset'));
  if (headers.get('x-ratelimit-remaining') === '0' && reset > 0) {
    resumeAt.set(headers.get('x-ratelimit-resource') ?? resource, reset * 1000 + 1000);
  }
}

function rateLimitWait(response: HttpResponse): number | null {
  const { status, headers, text } = response;
  const refused = status === 403 || status === 429;
  const retryAfter = Number(headers.get('retry-after'));
  if (refused && retryAfter > 0) return retryAfter * 1000;
  // GraphQL 被限流时照样返回 200，错误写在 errors 里
  const reset = Number(headers.get('x-ratelimit-reset'));
  const exhausted = headers.get('x-ratelimit-remaining') === '0' && reset > 0;
  const graphqlLimited = status === 200 && /"type"\s*:\s*"RATE_LIMITED"/.test(text);
  if (exhausted && (refused || graphqlLimited)) {
    return Math.max(reset * 1000 - Date.now(), 0) + 1000;
  }
  if (refused && /secondary rate limit/i.test(text)) return SECONDARY_WAIT_MS;
  return null;
}

interface GithubRequest {
  resource: Resource;
  path: string;
  body?: string;
  accept?: string;
}

async function send(request: GithubRequest, ctx: FetchContext, token: string) {
  const headers: Record<string, string> = {
    accept: request.accept ?? 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': API_VERSION,
  };
  if (request.body !== undefined) headers['content-type'] = 'application/json';
  for (let attempt = 0; ; attempt += 1) {
    await waitUntil(resumeAt.get(request.resource) ?? 0, request.resource);
    const response = await httpFetch(`${API}${request.path}`, ctx, {
      method: request.body === undefined ? 'GET' : 'POST',
      ...(request.body === undefined ? {} : { body: request.body }),
      headers,
    });
    noteQuota(request.resource, response.headers);
    const wait = rateLimitWait(response);
    if (wait === null) return response;
    if (attempt > 0) {
      throw new SourceFetchError('http', `GitHub 限流，等过一次仍被拒（HTTP ${response.status}）`);
    }
    await waitUntil(Date.now() + wait, request.resource);
  }
}

const ErrorBody = z.object({ message: z.string() });

function httpError(label: string, response: HttpResponse): SourceFetchError {
  let message = '';
  try {
    message = ErrorBody.parse(JSON.parse(response.text)).message;
  } catch {
    // 不是 GitHub 的 JSON 错误（如网关返回的 HTML），只报状态码
  }
  return new SourceFetchError(
    'http',
    `${label} HTTP ${response.status}${message ? `：${message.slice(0, 200)}` : ''}`,
  );
}

export async function githubRest(
  path: string,
  ctx: FetchContext,
  token: string,
  options: { accept?: string } = {},
): Promise<string | null> {
  const resource: Resource = path.startsWith('/search/') ? 'search' : 'core';
  const request = { resource, path, ...options };
  const response =
    resource === 'search'
      ? await searchQueue.add(() => send(request, ctx, token))
      : await send(request, ctx, token);
  if (response.status === 404) return null;
  if (response.status < 200 || response.status >= 300) throw httpError('GitHub', response);
  return response.text;
}

const GraphqlError = z.object({ type: z.string().optional(), message: z.string() });

export async function githubGraphql<T extends z.ZodType>(
  query: string,
  variables: Record<string, unknown>,
  data: T,
  ctx: FetchContext,
  token: string,
  allowed: readonly string[] = [],
): Promise<z.output<T>> {
  const response = await send(
    { resource: 'graphql', path: '/graphql', body: JSON.stringify({ query, variables }) },
    ctx,
    token,
  );
  if (response.status !== 200) throw httpError('GitHub GraphQL', response);
  return readGraphql(response.text, data, allowed);
}

export function readGraphql<T extends z.ZodType>(
  body: string,
  data: T,
  allowed: readonly string[] = [],
): z.output<T> {
  const schema = z.object({
    data: data.nullish(),
    errors: z.array(GraphqlError).default([]),
  });
  const parsed = readJson('GitHub GraphQL', schema, body);
  const unexpected = parsed.errors.filter((error) => !allowed.includes(error.type ?? ''));
  if (unexpected.length > 0) {
    const messages = unexpected.map((error) => error.message).join('；');
    throw new SourceFetchError('http', `GitHub GraphQL 报错：${messages.slice(0, 300)}`);
  }
  if (parsed.data === null || parsed.data === undefined) {
    throw new SourceFetchError('invalid', 'GitHub GraphQL 接口结构变了：没有 data');
  }
  return parsed.data;
}

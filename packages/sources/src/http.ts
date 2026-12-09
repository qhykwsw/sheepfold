import { SourceFetchError } from './errors';
import type { Throttle } from './throttle';

export interface FetchContext {
  rsshubBaseUrl: string;
  wechatRssBaseUrl?: string | undefined;
  fetch?: typeof fetch;
  throttle?: Throttle;
  contactEmail?: string | undefined;
  timeoutMs?: number;
}

export const USER_AGENT = 'Mozilla/5.0 (compatible; sheepfold/0.1)';
const CONTACT_REQUIRED_HOSTS = ['sec.gov'];
const DEFAULT_TIMEOUT_MS = 30_000;

export function httpGetText(
  url: string,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<string> {
  return httpText(url, ctx, { headers });
}

export function httpPostFormText(
  url: string,
  ctx: FetchContext,
  form: Record<string, string>,
  headers?: Record<string, string>,
): Promise<string> {
  return httpText(url, ctx, { method: 'POST', body: new URLSearchParams(form), headers });
}

export function httpPostJsonText(
  url: string,
  ctx: FetchContext,
  payload: unknown,
  headers?: Record<string, string>,
): Promise<string> {
  return httpText(url, ctx, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export async function httpGetCookies(url: string, ctx: FetchContext): Promise<Map<string, string>> {
  const response = await httpRequest(url, ctx, {});
  await response.body?.cancel();
  return new Map(
    response.headers.getSetCookie().map((line) => {
      const pair = line.split(';', 1)[0] ?? '';
      const at = pair.indexOf('=');
      return [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
    }),
  );
}

async function httpText(url: string, ctx: FetchContext, init: RequestOptions): Promise<string> {
  const response = await httpRequest(url, ctx, init);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return decode(bytes, response.headers.get('content-type'));
}

export async function httpGetBytes(url: string, ctx: FetchContext): Promise<ArrayBuffer> {
  return (await httpRequest(url, ctx, {})).arrayBuffer();
}

export async function httpGetFile(
  url: string,
  ctx: FetchContext,
): Promise<{ contentType: string | null; data: Buffer }> {
  const response = await httpRequest(url, ctx, {});
  return {
    contentType: response.headers.get('content-type'),
    data: Buffer.from(await response.arrayBuffer()),
  };
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  text: string;
}

export async function httpFetch(
  url: string,
  ctx: FetchContext,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<HttpResponse> {
  const response = await httpRequest(url, ctx, { ...init, anyStatus: true });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    status: response.status,
    headers: response.headers,
    text: decode(bytes, response.headers.get('content-type')),
  };
}

interface RequestOptions {
  method?: string;
  body?: URLSearchParams | string;
  headers?: Record<string, string> | undefined;
  anyStatus?: boolean;
}

async function httpRequest(
  url: string,
  ctx: FetchContext,
  init: RequestOptions,
): Promise<Response> {
  const headers = new Headers(init.headers);
  // 要求声明联系方式的站点一律用带联系邮箱的 User-Agent，信源配置里写的盖不掉它
  if (requiresContact(url) || !headers.has('user-agent')) {
    headers.set('user-agent', userAgentFor(url, ctx.contactEmail));
  }
  let response: Response;
  try {
    const request = () =>
      (ctx.fetch ?? fetch)(url, {
        method: init.method ?? 'GET',
        body: init.body,
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    response = await (ctx.throttle ? ctx.throttle(url, request) : request());
  } catch (cause) {
    throw new SourceFetchError('network', `请求失败：${describe(cause)}`, { cause });
  }
  if (!response.ok && !init.anyStatus) {
    throw new SourceFetchError('http', `HTTP ${response.status} ${response.statusText}`.trim(), {
      status: response.status,
    });
  }
  return response;
}

function requiresContact(url: string): boolean {
  const host = new URL(url).hostname;
  return CONTACT_REQUIRED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function userAgentFor(url: string, contactEmail: string | undefined): string {
  if (!requiresContact(url)) return USER_AGENT;
  if (!contactEmail) {
    throw new SourceFetchError(
      'unsupported',
      `${new URL(url).hostname} 要求声明联系邮箱，请在 .env 配置 SEC_CONTACT_EMAIL`,
    );
  }
  return `sheepfold/0.1 ${contactEmail}`;
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  const charset =
    matchCharset(contentType) ??
    sniffCharset(new TextDecoder('latin1').decode(bytes.slice(0, 2048)));
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function matchCharset(contentType: string | null): string | undefined {
  return contentType?.match(/charset=["']?([\w-]+)/i)?.[1];
}

function sniffCharset(head: string): string | undefined {
  return (
    head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
  );
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause as (Error & { code?: string }) | undefined;
  const detail = cause?.code ?? cause?.message;
  return detail ? `${error.message}（${detail}）` : error.message;
}

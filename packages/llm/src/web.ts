import { z } from 'zod';
import { LlmGatewayError } from './gateway';

export interface WebSearchResult {
  title: string;
  url: string;
  summary: string;
  siteName: string | null;
  date: string | null;
}

export interface WebPage {
  title: string;
  content: string;
}

export interface WebTools {
  search(query: string, count: number): Promise<WebSearchResult[]>;
  fetch(url: string): Promise<WebPage>;
}

export class WebFetchError extends Error {
  override name = 'WebFetchError';
}

const SearchResponse = z.object({
  results: z.array(
    z.object({
      title: z.string(),
      url: z.string(),
      snippet: z.string().nullish(),
      summary: z.string().nullish(),
      site_name: z.string().nullish(),
      date: z.string().nullish(),
    }),
  ),
});
const FetchResponse = z.object({ title: z.string().nullish(), content: z.string() });

export function createWebTools(options: {
  baseUrl: string;
  apiKey: () => Promise<string>;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): WebTools {
  const base = options.baseUrl.replace(/\/+$/, '');
  const call = async (path: string, body: unknown): Promise<{ status: number; text: string }> => {
    let key: string;
    try {
      key = await options.apiKey();
    } catch (error) {
      throw new LlmGatewayError(error instanceof Error ? error.message : String(error));
    }
    try {
      const response = await (options.fetch ?? fetch)(`${base}/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
      });
      return { status: response.status, text: await response.text() };
    } catch (error) {
      throw new LlmGatewayError(`联网接口连不上或超时：${String(error).slice(0, 200)}`);
    }
  };
  const fail = (what: string, status: number, text: string): never => {
    throw new LlmGatewayError(`${what}失败：HTTP ${status} ${text.slice(0, 200)}`);
  };
  return {
    async search(query, count) {
      const { status, text } = await call('search', { query, count });
      if (status !== 200) fail('联网搜索', status, text);
      const parsed = SearchResponse.safeParse(JSON.parse(text));
      if (!parsed.success) fail('联网搜索', status, '返回的结构不对');
      return parsed.data!.results.map((result) => ({
        title: result.title,
        url: result.url,
        summary: result.summary || result.snippet || '',
        siteName: result.site_name ?? null,
        date: result.date ? result.date.slice(0, 10) : null,
      }));
    },
    async fetch(url) {
      const { status, text } = await call('fetch', { url });
      // 403、404、504 是对方网页读不到（安全策略拒绝、没有正文、超时），不是接口本身的故障
      if (status === 403 || status === 404 || status === 504) {
        throw new WebFetchError(
          `读网页接口读不到这个网页（接口返回 HTTP ${status}，不代表页面不存在）：${url}`,
        );
      }
      if (status !== 200) fail('读网页', status, text);
      const parsed = FetchResponse.safeParse(JSON.parse(text));
      if (!parsed.success) fail('读网页', status, '返回的结构不对');
      return { title: parsed.data!.title ?? '', content: parsed.data!.content };
    },
  };
}

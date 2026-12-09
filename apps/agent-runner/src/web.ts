import { listAgentActions } from '@sheepfold/db';
import { LlmGatewayError, WebFetchError, type WebPage, type WebTools } from '@sheepfold/llm';
import { CommandError, record, type CommandDeps } from './commands';
import { WEB_FETCH_LIMIT, WEB_SEARCH_LIMIT } from './limits';

const PAGE_LIMIT = 15_000;

export interface WebCommandDeps extends CommandDeps {
  web: WebTools | null;
  read?: (url: string) => Promise<WebPage | null>;
}

function requireWeb(deps: WebCommandDeps): WebTools {
  if (!deps.web) {
    throw new CommandError('没有配置 WEB_TOOLS_BASE_URL（联网搜索和读网页接口的地址），用不了');
  }
  return deps.web;
}

async function useQuota(deps: WebCommandDeps, action: string, limit: number, what: string) {
  if (deps.runId === null) return;
  const used = (await listAgentActions(deps.db, deps.runId)).filter(
    (row) => row.action === action,
  ).length;
  if (used >= limit) throw new CommandError(`这次运行的${what}次数已用完（${limit} 次）`);
}

function asCommandError(error: unknown): never {
  if (error instanceof WebFetchError || error instanceof LlmGatewayError) {
    throw new CommandError(error.message);
  }
  throw error;
}

export async function webSearch(
  deps: WebCommandDeps,
  query: string,
  count: number,
): Promise<string> {
  const web = requireWeb(deps);
  if (!query.trim()) throw new CommandError('需要查询词');
  await useQuota(deps, 'web.search', WEB_SEARCH_LIMIT, '搜索');
  const results = await web
    .search(query.trim(), Math.min(Math.max(count, 1), 20))
    .catch(asCommandError);
  await record(deps, 'web.search', query.trim().slice(0, 200), { results: results.length }, null);
  if (results.length === 0) return '没有搜到结果';
  return results
    .map((result, index) =>
      [
        `${index + 1}. ${result.title}（${[result.siteName, result.date].filter(Boolean).join(' · ') || '日期不详'}）`,
        `   ${result.url}`,
        `   ${result.summary.replace(/\s+/g, ' ').slice(0, 300)}`,
      ].join('\n'),
    )
    .join('\n');
}

export async function webFetch(deps: WebCommandDeps, url: string): Promise<string> {
  const web = requireWeb(deps);
  if (!/^https?:\/\//.test(url)) throw new CommandError('需要一个 http 或 https 链接');
  await useQuota(deps, 'web.fetch', WEB_FETCH_LIMIT, '读网页');
  let page: WebPage;
  let direct = false;
  try {
    page = await web.fetch(url);
  } catch (error) {
    // 接口的抓取机器被拦或访问不到的页面（如 github.io），从运行机直接请求多半读得到
    const fallback =
      error instanceof WebFetchError && deps.read ? await deps.read(url).catch(() => null) : null;
    if (!fallback) asCommandError(error);
    page = fallback;
    direct = true;
  }
  await record(
    deps,
    'web.fetch',
    url.slice(0, 300),
    { length: page.content.length, ...(direct ? { direct: true } : {}) },
    null,
  );
  const content =
    page.content.length > PAGE_LIMIT
      ? `${page.content.slice(0, PAGE_LIMIT)}\n…（正文共 ${page.content.length} 字，已截断）`
      : page.content;
  return `# ${page.title || '（没有标题）'}\n\n${content}`;
}

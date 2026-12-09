import type { FetchedItem, SourceConfig } from '@sheepfold/domain';
import { CODE_ADAPTERS } from './adapters';
import { isArxivFeed, normalizeArxiv } from './arxiv';
import { SourceFetchError } from './errors';
import { parseFeedEntries } from './feed';
import { httpGetText, type FetchContext } from './http';
import { parseHtmlEntries } from './html';
import { parseJsonEntries } from './json';
import { finalize, type RawEntry } from './normalize';

export { extractArticle, extractPage, htmlToMarkdown, type ArticleBody } from './content';
export { SourceFetchError } from './errors';
export { httpGetText, USER_AGENT, type FetchContext } from './http';
export { createHostThrottle, type Throttle } from './throttle';

export async function fetchSource(config: SourceConfig, ctx: FetchContext): Promise<FetchedItem[]> {
  switch (config.kind) {
    case 'rss': {
      const body = await httpGetText(config.url, ctx, config.headers);
      const entries = parseFeedEntries(body);
      return finalize(
        isArxivFeed(config.url) ? normalizeArxiv(entries) : entries,
        config.url,
        config.allowEmpty,
      );
    }
    case 'rsshub': {
      const url = new URL(config.route, ctx.rsshubBaseUrl).toString();
      const body = await httpGetText(url, ctx, config.headers);
      return finalize(parseFeedEntries(body), url, config.allowEmpty);
    }
    case 'json': {
      const body = await httpGetText(config.url, ctx, config.headers);
      return finalize(parseJsonEntries(body, config), config.url, config.allowEmpty);
    }
    case 'html': {
      const body = await httpGetText(config.url, ctx, config.headers);
      return finalize(parseHtmlEntries(body, config), config.url, config.allowEmpty);
    }
    case 'wechat': {
      if (!ctx.wechatRssBaseUrl) {
        throw new SourceFetchError('unsupported', '未配置 WECHAT_RSS_BASE_URL，无法抓取公众号');
      }
      const url = new URL(
        `/feed/${encodeURIComponent(config.feedId)}.rss`,
        ctx.wechatRssBaseUrl,
      ).toString();
      const body = await httpGetText(url, ctx, config.headers);
      return finalize(parseFeedEntries(body).map(fixWechatLink), url, config.allowEmpty);
    }
    case 'code': {
      const adapter = CODE_ADAPTERS[config.adapter];
      if (!adapter) {
        throw new SourceFetchError('unsupported', `没有名为 ${config.adapter} 的代码适配器`);
      }
      const { entries, baseUrl } = await adapter(config.params ?? {}, ctx, config.headers);
      return finalize(entries, baseUrl, config.allowEmpty);
    }
  }
}

// we-mp-rss 的微信读书通道把短链里的 _ 写成了 ~（rachelos/we-mp-rss#467），短链只用 base64url 字符，~ 只会来自这个错误
function fixWechatLink(entry: RawEntry): RawEntry {
  const fix = (link: string | undefined) =>
    link?.startsWith('https://mp.weixin.qq.com/s/') ? link.replaceAll('~', '_') : link;
  return { ...entry, url: fix(entry.url), externalId: fix(entry.externalId) };
}

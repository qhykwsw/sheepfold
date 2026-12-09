import { load } from 'cheerio';
import { SourceFetchError } from '../../errors';
import { httpGetText, type FetchContext } from '../../http';

// Trending 没有接口，只能读页面；页面不用登录，所以不带令牌

const TRENDING = 'https://github.com/trending';

export interface TrendingRepo {
  fullName: string;
  starsInPeriod: number | null;
}

export function parseGithubTrending(html: string): TrendingRepo[] {
  const $ = load(html);
  const rows = $('article.Box-row').toArray();
  // 冷门语言的榜单可能确实是空的，页面会显示一个 blankslate；两样都没有就是页面改版了
  if (rows.length === 0 && $('.blankslate').length === 0) {
    throw new SourceFetchError('invalid', 'GitHub Trending 页面结构变了：找不到仓库列表');
  }
  return rows.map((row) => {
    const href = $(row).find('h2 a').attr('href') ?? '';
    const match = href.match(/^\/([\w.-]+\/[\w.-]+)$/);
    if (!match) {
      throw new SourceFetchError('invalid', `GitHub Trending 页面结构变了：仓库链接是 "${href}"`);
    }
    const stars = $(row)
      .find('.float-sm-right')
      .text()
      .match(/([\d,]+)\s+stars?\b/);
    return {
      fullName: match[1]!,
      starsInPeriod: stars ? Number(stars[1]!.replaceAll(',', '')) : null,
    };
  });
}

export async function fetchGithubTrending(
  since: 'daily' | 'weekly',
  ctx: FetchContext,
  language?: string,
): Promise<TrendingRepo[]> {
  const path = language ? `/${encodeURIComponent(language)}` : '';
  return parseGithubTrending(await httpGetText(`${TRENDING}${path}?since=${since}`, ctx));
}

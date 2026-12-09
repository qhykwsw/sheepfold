import { load } from 'cheerio';
import { parseFeedEntries } from '../feed';
import { httpGetText, type FetchContext } from '../http';

export interface BilibiliVideo {
  title: string;
  url: string;
  publishedAt: Date | null;
  plays: number;
  text: string;
}

export function parseBilibiliSearch(body: string): BilibiliVideo[] {
  return parseFeedEntries(body).flatMap((entry) => {
    if (!entry.title || !entry.url) return [];
    const description = load(entry.summary ?? entry.content ?? '').text();
    const plays = Number(description.match(/Play:\s*(\d+)/)?.[1] ?? Number.NaN);
    if (!Number.isFinite(plays)) return [];
    return [
      {
        title: entry.title,
        url: entry.url,
        publishedAt: entry.publishedAt ?? null,
        plays,
        text: `${entry.title}\n${description}`,
      },
    ];
  });
}

// B 站搜索要 wbi 签名和 Cookie，所以经 RSSHub（带浏览器的镜像）取
export async function searchBilibiliVideos(
  keyword: string,
  ctx: FetchContext,
): Promise<BilibiliVideo[]> {
  const url = new URL(
    `/bilibili/vsearch/${encodeURIComponent(keyword)}/click`,
    ctx.rsshubBaseUrl,
  ).toString();
  return parseBilibiliSearch(await httpGetText(url, ctx));
}

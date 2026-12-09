import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';
import type { RawEntry } from '../normalize';
import type { CodeAdapterResult } from './index';

const BASE_URL = 'https://www1.hkexnews.hk';
// 近 1 天的列表（lcisehk1relsdc）只有最新约 500 条、第 2 页就跳回几个月前，所以用近 7 天的
const pageUrl = (page: number) => `${BASE_URL}/ncms/json/eds/lcisehk7relsdc_${page}.json`;

const Params = z.object({ stockCodes: z.array(z.string().regex(/^\d{5}$/)).min(1) });

const Page = z.object({
  maxNumOfFile: z.number().int().min(1),
  newsInfoLst: z.array(
    z.object({
      newsId: z.union([z.number(), z.string()]),
      title: z.string(),
      lTxt: z.string().optional(),
      webPath: z.string(),
      relTime: z.string(),
      stock: z.array(z.object({ sc: z.string(), sn: z.string() })).default([]),
    }),
  ),
});

export function parseHkexTime(value: string): Date | null {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:00+08:00`);
}

export async function hkexAnnouncements(
  params: unknown,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<CodeAdapterResult> {
  const { stockCodes } = Params.parse(params);
  const wanted = new Set(stockCodes);
  const first = parsePage(await httpGetText(pageUrl(1), ctx, headers));
  const pages = [first];
  for (let page = 2; page <= first.maxNumOfFile; page += 1) {
    pages.push(parsePage(await httpGetText(pageUrl(page), ctx, headers)));
  }
  const entries: RawEntry[] = pages
    .flatMap((page) => page.newsInfoLst)
    .flatMap((news) => {
      const stock = news.stock.find((s) => wanted.has(s.sc));
      if (!stock) return [];
      return [
        {
          externalId: String(news.newsId),
          url: new URL(news.webPath, BASE_URL).toString(),
          title: `${stock.sn}：${news.title}`,
          summary: news.lTxt,
          publishedAt: parseHkexTime(news.relTime),
          raw: news,
        },
      ];
    });
  return { entries, baseUrl: BASE_URL };
}

function parsePage(body: string): z.infer<typeof Page> {
  const parsed = Page.safeParse(JSON.parse(body));
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `披露易返回的结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data;
}

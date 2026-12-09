import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpPostFormText, type FetchContext } from '../http';
import type { RawEntry } from '../normalize';
import type { CodeAdapterResult } from './index';

export const CNINFO_QUERY_URL = 'http://www.cninfo.com.cn/new/hisAnnouncement/query';
export const CNINFO_PDF_BASE_URL = 'http://static.cninfo.com.cn/';
const PAGE_SIZE = 10;

const Params = z.object({
  stocks: z
    .array(
      z.object({ code: z.string().regex(/^\d{6}$/), orgId: z.string().min(1), name: z.string() }),
    )
    .min(1),
});

const QueryResult = z.object({
  announcements: z
    .array(
      z.object({
        announcementId: z.string(),
        announcementTitle: z.string(),
        announcementTime: z.number(),
        adjunctUrl: z.string(),
        secName: z.string().nullish(),
      }),
    )
    .nullable(),
});

const columnOf = (code: string) => (code.startsWith('6') ? 'sse' : 'szse');

export async function cninfoAnnouncements(
  params: unknown,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<CodeAdapterResult> {
  const { stocks } = Params.parse(params);
  const entries: RawEntry[] = [];
  for (const stock of stocks) {
    const body = await httpPostFormText(
      CNINFO_QUERY_URL,
      ctx,
      {
        pageNum: '1',
        pageSize: String(PAGE_SIZE),
        column: columnOf(stock.code),
        tabName: 'fulltext',
        stock: `${stock.code},${stock.orgId}`,
      },
      headers,
    );
    const parsed = QueryResult.safeParse(JSON.parse(body));
    if (!parsed.success) {
      throw new SourceFetchError(
        'invalid',
        `巨潮返回的结构变了：${parsed.error.message.slice(0, 300)}`,
      );
    }
    for (const item of parsed.data.announcements ?? []) {
      entries.push({
        externalId: item.announcementId,
        url: new URL(item.adjunctUrl, CNINFO_PDF_BASE_URL).toString(),
        // 标题里会带搜索高亮的 <em> 标签
        title: `${item.secName ?? stock.name}：${item.announcementTitle.replace(/<\/?em>/g, '')}`,
        publishedAt: new Date(item.announcementTime),
        raw: item,
      });
    }
  }
  return { entries, baseUrl: CNINFO_QUERY_URL };
}

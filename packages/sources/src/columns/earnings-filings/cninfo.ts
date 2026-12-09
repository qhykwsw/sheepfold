import { shanghaiDay, type EarningsFiling, type EarningsListing } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpGetBytes, httpPostFormText, type FetchContext } from '../../http';
import { CNINFO_PDF_BASE_URL, CNINFO_QUERY_URL } from '../../adapters/cninfo';
import { readJson } from '../competitions/shared';
import { pdfText } from './pdf';

// 沪深两市都用带 _szsh 的这一组
const PERIODIC_CATEGORIES = [
  'category_ndbg_szsh',
  'category_bndbg_szsh',
  'category_yjdbg_szsh',
  'category_sjdbg_szsh',
].join(';');
const PAGE_SIZE = 30;
const MAX_PAGES = 5;
const TEXT_MAX_CHARS = 15_000;

const Announcement = z.object({
  announcementId: z.string(),
  announcementTitle: z.string(),
  announcementTime: z.number(),
  adjunctUrl: z.string(),
  adjunctType: z.string().nullish(),
});
type Announcement = z.infer<typeof Announcement>;

const QueryResult = z.object({
  announcements: z.array(Announcement).nullable(),
  hasMore: z.boolean(),
});

// 2021 年以前季报的"正文"是当时的简版，完整的叫"全文"
const REPORT_TITLE =
  /(\d{4})\s*年?\s*(年度|半年度|第?[一三]季度)报告(?:全文)?\s*(?:[（(]([^（()）]*)[）)])?$/;
const DROPPED_NOTE = /已取消|前$|英文/;

const columnOf = (code: string) => (code.startsWith('6') ? 'sse' : 'szse');

function pickReports(rows: Announcement[], since: Date): Omit<EarningsFiling, 'text'>[] {
  const latest = new Map<string, Announcement>();
  for (const row of rows) {
    // 标题里会带搜索高亮的 <em> 标签
    const title = row.announcementTitle.replace(/<\/?em>/g, '').trim();
    const match = title.match(REPORT_TITLE);
    if (!match || DROPPED_NOTE.test(match[3] ?? '')) continue;
    if (row.adjunctType && row.adjunctType.toUpperCase() !== 'PDF') continue;
    const period = `${match[1]}${match[2]!.replace('第', '')}`;
    const kept = latest.get(period);
    const newer =
      !kept ||
      row.announcementTime > kept.announcementTime ||
      (row.announcementTime === kept.announcementTime &&
        Number(row.announcementId) > Number(kept.announcementId));
    if (newer) latest.set(period, { ...row, announcementTitle: title });
  }
  // 接口只给披露日，since 也按北京时间的日期比
  const sinceDay = new Date(`${shanghaiDay(since)}T00:00:00+08:00`).getTime();
  return [...latest.values()]
    .filter((row) => row.announcementTime >= sinceDay)
    .sort((a, b) => b.announcementTime - a.announcementTime)
    .map((row) => ({
      market: 'cn' as const,
      title: row.announcementTitle,
      url: new URL(row.adjunctUrl, CNINFO_PDF_BASE_URL).toString(),
      disclosedAt: new Date(row.announcementTime),
    }));
}

export function parseCninfoEarnings(body: string, since: Date): Omit<EarningsFiling, 'text'>[] {
  return pickReports(readJson('巨潮', QueryResult, body).announcements ?? [], since);
}

export async function fetchCninfoEarnings(
  listing: EarningsListing,
  ctx: FetchContext,
  since: Date,
): Promise<EarningsFiling[]> {
  if (!listing.orgId) {
    throw new SourceFetchError('unsupported', `${listing.name} 没有配置巨潮的 orgId`);
  }
  // 结束日期多给一天，免得进程时钟和巨潮差几分钟时漏掉当天的
  const until = shanghaiDay(new Date(Date.now() + 86_400_000));
  const rows: Announcement[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await httpPostFormText(CNINFO_QUERY_URL, ctx, {
      pageNum: String(page),
      pageSize: String(PAGE_SIZE),
      column: columnOf(listing.code),
      tabName: 'fulltext',
      stock: `${listing.code},${listing.orgId}`,
      category: PERIODIC_CATEGORIES,
      seDate: `${shanghaiDay(since)}~${until}`,
    });
    const { announcements, hasMore } = readJson('巨潮', QueryResult, body);
    rows.push(...(announcements ?? []));
    if (!hasMore) break;
  }
  const found: EarningsFiling[] = [];
  for (const report of pickReports(rows, since)) {
    const text = await pdfText(await httpGetBytes(report.url, ctx), TEXT_MAX_CHARS);
    // 扫描件取不出文字，模型没法读，不要
    if (text) found.push({ ...report, text });
  }
  return found;
}

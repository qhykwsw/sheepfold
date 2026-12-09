import type { CalendarEntry, EarningsListing } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, httpPostFormText, type FetchContext } from '../http';

const PERIOD_LABELS: Record<string, string> = {
  '03-31': '一季报',
  '06-30': '半年报',
  '09-30': '三季报',
  '12-31': '年报',
};

export function recentPeriods(today: string): string[] {
  const year = Number(today.slice(0, 4));
  const ends = [year - 1, year].flatMap((y) =>
    Object.keys(PERIOD_LABELS).map((md) => `${y}-${md}`),
  );
  return ends.filter((end) => end < today).slice(-2);
}

const Prbook = z.object({
  prbookinfos: z
    .array(
      z.object({
        seccode: z.string(),
        secname: z.string(),
        f001d_0102: z.string(),
        f002d_0102: z.string().nullish(),
        f003d_0102: z.string().nullish(),
        f004d_0102: z.string().nullish(),
        f005d_0102: z.string().nullish(),
        f006d_0102: z.string().nullish(),
      }),
    )
    .nullish(),
});

/** 巨潮的预约披露表：首次预约 f002，三次变更 f003–f005，实际披露 f006 */
export function parsePrbook(body: string): CalendarEntry[] {
  const parsed = Prbook.safeParse(JSON.parse(body));
  if (!parsed.success) throw new SourceFetchError('invalid', '巨潮预约披露接口结构变了');
  return (parsed.data.prbookinfos ?? []).flatMap((row) => {
    const changes = [row.f003d_0102, row.f004d_0102, row.f005d_0102].filter(
      (d): d is string => !!d,
    );
    const scheduled = changes.at(-1) ?? row.f002d_0102;
    const date = row.f006d_0102 || scheduled;
    if (!date) return [];
    const period = row.f001d_0102;
    const label = `${period.slice(0, 4)} 年${PERIOD_LABELS[period.slice(5)] ?? '定期报告'}`;
    return [
      {
        kind: 'earnings' as const,
        source: 'cninfo',
        externalId: `cninfo:${row.seccode}:${period}`,
        date,
        title: `${row.secname.replace(/\s+/g, '')} ${label}`,
        subject: row.secname.replace(/\s+/g, ''),
        url: null,
        detail: {
          market: 'A股',
          code: row.seccode,
          period,
          firstScheduled: row.f002d_0102 || null,
          changes,
          disclosed: Boolean(row.f006d_0102),
        },
      },
    ];
  });
}

const NasdaqEarnings = z.object({ data: z.object({ reportText: z.string() }).nullable() });

export function parseNasdaqEarnings(
  body: string,
  stock: { symbol: string; name: string },
): CalendarEntry | null {
  const text = NasdaqEarnings.parse(JSON.parse(body)).data?.reportText ?? '';
  const match = text.match(/report earnings on\s+(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const date = `${match[3]}-${match[1]}-${match[2]}`;
  return {
    kind: 'earnings',
    source: 'nasdaq',
    externalId: `nasdaq:${stock.symbol}:${date.slice(0, 7)}`,
    date,
    title: `${stock.name}（${stock.symbol}）财报`,
    subject: stock.name,
    url: `https://www.nasdaq.com/market-activity/stocks/${stock.symbol.toLowerCase()}/earnings`,
    detail: {
      market: '美股',
      symbol: stock.symbol,
      confirmed: !/estimated/i.test(text),
      timing: /after market close/i.test(text)
        ? '盘后'
        : /before market open/i.test(text)
          ? '盘前'
          : null,
    },
  };
}

export async function fetchEarnings(
  ctx: FetchContext,
  today: string,
  listings: readonly EarningsListing[],
): Promise<CalendarEntry[]> {
  const entries: CalendarEntry[] = [];
  const aShares = listings.filter((listing) => listing.market === 'cn');
  for (const period of recentPeriods(today)) {
    for (const stock of aShares) {
      const body = await httpPostFormText(
        'http://www.cninfo.com.cn/new/information/getPrbookInfo',
        ctx,
        {
          sectionTime: period,
          firstTime: '',
          lastTime: '',
          market: 'szsh',
          stockCode: stock.code,
          orderClos: '',
          isDesc: '',
          pagesize: '10',
          pagenum: '1',
        },
      );
      entries.push(
        ...parsePrbook(body).map((entry) => ({
          ...entry,
          detail: { ...entry.detail, company: stock.company, domain: stock.domain },
        })),
      );
    }
  }
  for (const listing of listings) {
    if (listing.market !== 'us' || !listing.ticker) continue;
    const body = await httpGetText(
      `https://api.nasdaq.com/api/analyst/${listing.ticker}/earnings-date`,
      ctx,
      { accept: 'application/json' },
    );
    const entry = parseNasdaqEarnings(body, { symbol: listing.ticker, name: listing.name });
    if (entry) {
      entries.push({
        ...entry,
        detail: { ...entry.detail, company: listing.company, domain: listing.domain },
      });
    }
  }
  return entries;
}

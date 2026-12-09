import { shanghaiDay, type EarningsFiling, type EarningsListing } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpGetBytes, httpGetText, type FetchContext } from '../../http';
import { plainText, readJson } from '../competitions/shared';
import { pdfText } from './pdf';
import { parseHkexTime } from '../../adapters/hkex';

// 和公告适配器用同一个前缀，财报靠这个地址对上已收录的公告条目
const BASE_URL = 'https://www1.hkexnews.hk';
// 标题搜索只认披露易内部的 stockId；这个接口只支持 JSONP，不带 callback 返回空
const stockUrl = (code: string) =>
  `${BASE_URL}/search/prefix.do?callback=callback&lang=ZH&type=A&name=${code}&market=SEHK`;
// 查"财务资料"整组再按类别筛，比末期、中期、季度各查一次少两次请求；rowRange 是总行数，不是每页行数
const searchUrl = (stockId: number, from: string, to: string, rows: number) =>
  `${BASE_URL}/search/titleSearchServlet.do?sortDir=0&sortByOptions=DateTime&category=0&market=SEHK` +
  `&stockId=${stockId}&documentType=-1&fromDate=${from}&toDate=${to}&title=&searchType=1` +
  `&t1code=10000&t2Gcode=3&t2code=-2&rowRange=${rows}&lang=zh`;
const ROW_RANGE = 100;
const TEXT_MAX_CHARS = 15_000;

const RESULTS_CATEGORIES = ['末期業績', '中期業績', '季度業績'];
const FOLLOW_UP_TITLE = /補充|澄清|更正/;

const StockLookup = z.object({
  stockInfo: z.array(z.object({ stockId: z.number(), code: z.string() })),
});

const SearchResponse = z.object({
  result: z.string(),
  hasNextRow: z.boolean(),
  recordCnt: z.number(),
});

const Rows = z.array(
  z.object({
    TITLE: z.string(),
    DATE_TIME: z.string(),
    LONG_TEXT: z.string(),
    FILE_TYPE: z.string(),
    FILE_LINK: z.string(),
  }),
);

function hkTime(value: string): Date {
  const time = parseHkexTime(value);
  if (!time) throw new SourceFetchError('invalid', `披露易的发布时间读不懂：${value}`);
  return time;
}

// 香港和北京同为 UTC+8
const hkDate = (time: Date) => shanghaiDay(time).replaceAll('-', '');

function readSearch(body: string) {
  const { result, hasNextRow, recordCnt } = readJson('披露易', SearchResponse, body);
  return { rows: readJson('披露易', Rows, result), hasNextRow, recordCnt };
}

export function parseHkexEarnings(body: string, since: Date): Omit<EarningsFiling, 'text'>[] {
  return readSearch(body).rows.flatMap((row) => {
    const categories = plainText(row.LONG_TEXT)
      .replace(/^.*\[|\]$/g, '')
      .split('/')
      .map((category) => category.trim());
    const title = plainText(row.TITLE);
    const disclosedAt = hkTime(row.DATE_TIME);
    const wanted =
      categories.some((category) => RESULTS_CATEGORIES.includes(category)) &&
      !FOLLOW_UP_TITLE.test(title) &&
      row.FILE_TYPE.toUpperCase() === 'PDF' &&
      disclosedAt >= since;
    if (!wanted) return [];
    return [
      {
        market: 'hk' as const,
        title,
        url: new URL(row.FILE_LINK, BASE_URL).toString(),
        disclosedAt,
      },
    ];
  });
}

async function findStockId(code: string, ctx: FetchContext): Promise<number> {
  const body = await httpGetText(stockUrl(code), ctx);
  const json = body.trim().match(/^callback\((.*)\);?$/s)?.[1];
  if (!json) {
    throw new SourceFetchError(
      'invalid',
      `披露易的股票查询返回的不是 JSONP：${body.slice(0, 100)}`,
    );
  }
  // 按前缀联想，02400 会连带出 24000 这类窝轮，只认代码完全一样的
  const stock = readJson('披露易', StockLookup, json).stockInfo.find((info) => info.code === code);
  if (!stock) throw new SourceFetchError('invalid', `披露易查不到股票代码 ${code}`);
  return stock.stockId;
}

export async function fetchHkexEarnings(
  listing: EarningsListing,
  ctx: FetchContext,
  since: Date,
): Promise<EarningsFiling[]> {
  const stockId = await findStockId(listing.code, ctx);
  // 结束日期多给一天，免得进程时钟和披露易差几分钟时漏掉当天的
  const url = (rows: number) =>
    searchUrl(stockId, hkDate(since), hkDate(new Date(Date.now() + 86_400_000)), rows);
  let body = await httpGetText(url(ROW_RANGE), ctx);
  const { hasNextRow, recordCnt } = readSearch(body);
  if (hasNextRow) body = await httpGetText(url(recordCnt), ctx);
  const found: EarningsFiling[] = [];
  for (const filing of parseHkexEarnings(body, since)) {
    const text = await pdfText(await httpGetBytes(filing.url, ctx), TEXT_MAX_CHARS);
    // 扫描件取不出文字，模型没法读，不要
    if (text) found.push({ ...filing, text });
  }
  return found;
}

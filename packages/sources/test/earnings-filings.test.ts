import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCninfoEarnings } from '../src/columns/earnings-filings/cninfo';
import { parseHkexEarnings } from '../src/columns/earnings-filings/hkex';
import { SourceFetchError } from '../src/errors';

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/earnings-filings/${name}.json`, import.meta.url), 'utf8');
const YEAR_AGO = new Date('2025-11-27T00:00:00+08:00');
const LONG_AGO = new Date('2019-01-01T00:00:00+08:00');

describe('财报原文：巨潮', () => {
  it('只留定期报告的正文，不要摘要和英文版', () => {
    const list = parseCninfoEarnings(fixture('cninfo'), YEAR_AGO);
    expect(list.map((filing) => filing.title)).toEqual([
      '2026年三季度报告',
      '2026年半年度报告',
      '2026年一季度报告',
      '2025年年度报告',
    ]);
    expect(list[0]).toEqual({
      market: 'cn',
      title: '2026年三季度报告',
      url: 'http://static.cninfo.com.cn/finalpage/2026-10-30/1225642884.PDF',
      disclosedAt: new Date('2026-10-30T00:00:00+08:00'),
    });
  });

  it('since 按北京时间的日期比，之前披露的不要', () => {
    const titles = (since: string) =>
      parseCninfoEarnings(fixture('cninfo'), new Date(since)).map((filing) => filing.title);
    expect(titles('2026-08-26T18:00:00+08:00')).toEqual(['2026年三季度报告', '2026年半年度报告']);
    expect(titles('2026-08-27T00:00:00+08:00')).toEqual(['2026年三季度报告']);
  });

  it('有更新版时只要更新版，已取消的不要', () => {
    const list = parseCninfoEarnings(fixture('cninfo-revised'), LONG_AGO);
    expect(list.map((filing) => [filing.title, filing.url.split('/').pop()])).toEqual([
      ['2022年年度报告（更新后）', '1217119396.PDF'],
      ['2023年一季度报告', '1216612519.PDF'],
      ['2019年年度报告（更新后）', '1208188552.PDF'],
    ]);
  });

  it('旧版没有标记时，同一个报告期也只留后披露的那份；预告、快报和更正公告不算', () => {
    const row = (announcementId: string, announcementTitle: string, day: string) => ({
      announcementId,
      announcementTitle,
      announcementTime: new Date(`${day}T00:00:00+08:00`).getTime(),
      adjunctUrl: `finalpage/${day}/${announcementId}.PDF`,
      adjunctType: 'PDF',
    });
    const body = JSON.stringify({
      hasMore: false,
      announcements: [
        row('5', '某某股份有限公司2025年年度报告（修订版）', '2026-05-20'),
        row('4', '关于2025年年度报告的更正公告', '2026-05-20'),
        row('3', '某某股份有限公司2025年年度报告', '2026-04-20'),
        row('2', '2025年度业绩快报', '2026-02-27'),
        row('1', '2025年度业绩预告', '2026-01-30'),
      ],
    });
    expect(parseCninfoEarnings(body, YEAR_AGO).map((filing) => filing.title)).toEqual([
      '某某股份有限公司2025年年度报告（修订版）',
    ]);
  });

  it('查不到公告时返回空，结构变了报格式不符', () => {
    expect(parseCninfoEarnings('{"announcements":null,"hasMore":false}', YEAR_AGO)).toEqual([]);
    expect(() => parseCninfoEarnings('{"data":[]}', YEAR_AGO)).toThrow(SourceFetchError);
  });
});

describe('财报原文：披露易', () => {
  it('只留业绩公告，不要补充公告、附属公司的业绩、股息和董事会日期', () => {
    const list = parseHkexEarnings(fixture('hkex-netdragon'), YEAR_AGO);
    expect(list).toEqual([
      {
        market: 'hk',
        title: '截至二零二六年六月三十日止六個月之中期業績公佈',
        url: 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0827/2026082700912_c.pdf',
        disclosedAt: new Date('2026-08-27T18:08:00+08:00'),
      },
      {
        market: 'hk',
        title: '截至二零二五年十二月三十一日止年度末期業績公佈',
        url: 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0326/2026032601929_c.pdf',
        disclosedAt: new Date('2026-03-26T21:09:00+08:00'),
      },
    ]);
  });

  it('盈利预告不算', () => {
    expect(parseHkexEarnings(fixture('hkex-xd'), YEAR_AGO).map((filing) => filing.title)).toEqual([
      '截至2026年6月30日止六個月的中期業績公告',
      '截至2025年12月31日止年度業績公告',
    ]);
  });

  it('标题里的换行并成空格；since 之前披露的不要', () => {
    const titles = (since: string) =>
      parseHkexEarnings(fixture('hkex-bilibili'), new Date(since)).map((filing) => filing.title);
    expect(titles('2025-11-27T00:00:00+08:00')).toEqual([
      '內幕消息 2026 年第三季度未經審計的財務業績公告',
      '截至2026年6月30日止六個月的中期業績公告',
      '內幕消息 - 2026年第二季度未經審計的財務業績公告',
    ]);
    expect(titles('2026-08-27T19:10:00+08:00')).toEqual([
      '內幕消息 2026 年第三季度未經審計的財務業績公告',
      '截至2026年6月30日止六個月的中期業績公告',
    ]);
  });

  it('查不到公告时返回空，结构变了报格式不符', () => {
    const empty = '{"result":"[]","hasNextRow":false,"recordCnt":0}';
    expect(parseHkexEarnings(empty, YEAR_AGO)).toEqual([]);
    expect(() => parseHkexEarnings('{"result":null}', YEAR_AGO)).toThrow(SourceFetchError);
  });
});

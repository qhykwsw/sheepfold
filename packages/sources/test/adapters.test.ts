import { describe, expect, it } from 'vitest';
import { fetchSource, type FetchContext } from '../src';

function ctx(respond: (url: string, init?: RequestInit) => unknown): FetchContext {
  return {
    rsshubBaseUrl: 'http://rsshub.test',
    fetch: async (input, init) =>
      new Response(JSON.stringify(respond(String(input), init)), {
        headers: { 'content-type': 'application/json' },
      }),
  };
}

describe('hkex-announcements', () => {
  const news = (newsId: number, sc: string, sn: string) => ({
    newsId,
    title: '中期業績公告',
    lTxt: '公告及通告 - [中期業績]',
    webPath: `/listedco/listconews/sehk/2026/1026/${newsId}_c.pdf`,
    relTime: '26/10/2026 17:02',
    stock: [{ sc, sn }],
  });

  it('翻完所有分页，只保留关注的股票，时间按香港时区解析', async () => {
    const requested: string[] = [];
    const items = await fetchSource(
      { kind: 'code', adapter: 'hkex-announcements', params: { stockCodes: ['00700'] } },
      ctx((url) => {
        requested.push(url);
        return url.endsWith('_1.json')
          ? { maxNumOfFile: 2, newsInfoLst: [news(1, '00236', '香港生力啤')] }
          : { maxNumOfFile: 2, newsInfoLst: [news(2, '00700', '騰訊控股')] };
      }),
    );
    expect(requested).toHaveLength(2);
    expect(items).toMatchObject([
      {
        externalId: '2',
        url: 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/1026/2_c.pdf',
        title: '騰訊控股：中期業績公告',
        publishedAt: new Date('2026-10-26T09:02:00Z'),
      },
    ]);
  });
});

describe('cninfo-announcements', () => {
  it('按沪深市场逐家查询，去掉标题里的高亮标签', async () => {
    const forms: string[] = [];
    const items = await fetchSource(
      {
        kind: 'code',
        adapter: 'cninfo-announcements',
        params: {
          stocks: [
            { code: '603444', orgId: 'a', name: '吉比特' },
            { code: '002555', orgId: 'b', name: '三七互娱' },
          ],
        },
      },
      ctx((_url, init) => {
        const form = new URLSearchParams(init?.body as URLSearchParams);
        forms.push(`${form.get('column')}:${form.get('stock')}`);
        return {
          announcements: [
            {
              announcementId: form.get('stock')!,
              announcementTitle: '<em>2026</em>年第三季度报告',
              announcementTime: 1789488000000,
              adjunctUrl: 'finalpage/2026-10-26/1.PDF',
              secName: null,
            },
          ],
        };
      }),
    );
    expect(forms).toEqual(['sse:603444,a', 'szse:002555,b']);
    expect(items.map((item) => item.title)).toEqual([
      '吉比特：2026年第三季度报告',
      '三七互娱：2026年第三季度报告',
    ]);
    expect(items[0]!.url).toBe('http://static.cninfo.com.cn/finalpage/2026-10-26/1.PDF');
  });
});

describe('sec-filings', () => {
  const SUBMISSIONS = 'https://data.sec.gov/submissions/CIK0001110646.json';
  const folder = (accession: string) =>
    `https://www.sec.gov/Archives/edgar/data/1110646/${accession.replaceAll('-', '')}`;
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

  interface Row {
    accession: string;
    form: string;
    accepted: string;
    items?: string;
    primary?: string;
  }
  const submissions = (rows: Row[]) =>
    JSON.stringify({
      name: 'NetEase, Inc.',
      filings: {
        recent: {
          accessionNumber: rows.map((r) => r.accession),
          filingDate: rows.map((r) => r.accepted.slice(0, 10)),
          reportDate: rows.map(() => ''),
          acceptanceDateTime: rows.map((r) => r.accepted),
          form: rows.map((r) => r.form),
          items: rows.map((r) => r.items ?? ''),
          primaryDocument: rows.map((r) => r.primary ?? 'main.htm'),
        },
      },
    });
  const indexPage = (documents: [name: string, type: string][]) =>
    `<table class="tableFile"><tr><th>Seq</th><th>Description</th><th>Document</th><th>Type</th><th>Size</th></tr>${documents
      .map(
        ([name, type], i) =>
          `<tr><td>${i + 1}</td><td>EXHIBIT</td><td><a href="/Archives/${name}">${name}</a></td><td>${type}</td><td>1</td></tr>`,
      )
      .join('')}</table>`;

  function secCtx(pages: Record<string, string>, requested: string[]): FetchContext {
    return {
      rsshubBaseUrl: 'http://rsshub.test',
      contactEmail: 'sheepfold@example.com',
      fetch: async (input) => {
        const url = String(input);
        requested.push(url);
        const body = pages[url];
        return body === undefined ? new Response('', { status: 404 }) : new Response(body);
      },
    };
  }

  it('列出最近的文件，去掉内部人持股申报；ID 和链接沿用 EDGAR Atom 的格式', async () => {
    const requested: string[] = [];
    const items = await fetchSource(
      { kind: 'code', adapter: 'sec-filings', params: { cik: '0001110646' } },
      secCtx(
        {
          [SUBMISSIONS]: submissions([
            { accession: '0001-26-000003', form: '4', accepted: '2026-11-10T21:00:00.000Z' },
            {
              accession: '0001-26-000002',
              form: '8-K',
              accepted: '2026-11-03T11:02:20.000Z',
              items: '2.02,9.01',
            },
            { accession: '0001-26-000001', form: '10-Q', accepted: '2026-11-01T20:15:00.000Z' },
          ]),
        },
        requested,
      ),
    );
    expect(requested).toEqual([SUBMISSIONS]);
    expect(items).toMatchObject([
      {
        externalId: 'urn:tag:sec.gov,2008:accession-number=0001-26-000002',
        url: `${folder('0001-26-000002')}/0001-26-000002-index.htm`,
        title: 'NetEase, Inc. 8-K',
        publishedAt: new Date('2026-11-03T11:02:20Z'),
        content: null,
      },
      { title: 'NetEase, Inc. 10-Q' },
    ]);
    expect(items[0]!.summary).toContain('Item 2.02 Results of Operations and Financial Condition');
  });

  it('近两天的 6-K、8-K 取新闻稿附件开头作正文，没有附件取主文档，取不到的这次先不收', async () => {
    const requested: string[] = [];
    const items = await fetchSource(
      { kind: 'code', adapter: 'sec-filings', params: { cik: '1110646' } },
      secCtx(
        {
          [SUBMISSIONS]: submissions([
            { accession: '0001-26-000014', form: '6-K', accepted: hoursAgo(1) },
            { accession: '0001-26-000013', form: '8-K', accepted: hoursAgo(2), primary: 'b8k.htm' },
            { accession: '0001-26-000012', form: '6-K', accepted: hoursAgo(3) },
            { accession: '0001-26-000011', form: '6-K', accepted: hoursAgo(72) },
          ]),
          [`${folder('0001-26-000014')}/0001-26-000014-index.htm`]: indexPage([
            ['a6k.htm', '6-K'],
            ['a_ex99-1.htm', 'EX-99.1'],
          ]),
          [`${folder('0001-26-000014')}/a_ex99-1.htm`]:
            '<p><b>NetEase Announces Third Quarter 2026 Unaudited Financial Results</b></p><table><tr><td><p>Net revenues were RMB27.9 billion &amp; rising</p></td></tr></table>',
          [`${folder('0001-26-000013')}/0001-26-000013-index.htm`]: indexPage([['b8k.htm', '8-K']]),
          [`${folder('0001-26-000013')}/b8k.htm`]: '<div><p>Item 5.02 The CFO resigned.</p></div>',
        },
        requested,
      ),
    );
    expect(items.map((item) => item.externalId.slice(-6))).toEqual(['000014', '000013', '000011']);
    expect(items[0]!.content).toBe(
      '<p>NetEase Announces Third Quarter 2026 Unaudited Financial Results</p>\n<p>Net revenues were RMB27.9 billion &amp; rising</p>',
    );
    expect(items[1]!.content).toBe('<p>Item 5.02 The CFO resigned.</p>');
    expect(items[2]!.content).toBeNull();
    expect(requested.some((url) => url.includes('000011'))).toBe(false);
  });
});

describe('未知的代码适配器', () => {
  it('报 unsupported', async () => {
    await expect(
      fetchSource(
        { kind: 'code', adapter: 'nope' },
        ctx(() => ({})),
      ),
    ).rejects.toMatchObject({ kind: 'unsupported' });
  });
});

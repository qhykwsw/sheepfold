import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArenaParquet } from '../src/columns/arena';
import { parseAaLlms, parseAaMedia } from '../src/columns/artificial-analysis';
import { parseNasdaqEarnings, parsePrbook, recentPeriods } from '../src/columns/earnings';
import { parseEpicFreeGames, parseGamerPower } from '../src/columns/giveaways';
import { parseLicenseList, parseLicenseTable } from '../src/columns/licenses';
import { parseBilibiliSearch } from '../src/columns/bilibili';
import {
  parseConcurrentRanks,
  parseFollowers,
  parseHomeTabs,
  parseReleaseDay,
  parseSearchResults,
  parseSteamApp,
} from '../src/columns/steam';

describe('模型排行', () => {
  it('只取总榜，整数列转成 number', async () => {
    const bytes = readFileSync(new URL('fixtures/arena-text-to-video.parquet', import.meta.url));
    const entries = await parseArenaParquet(
      'text_to_video',
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    expect(entries.length).toBeGreaterThan(10);
    expect(entries[0]).toMatchObject({ arena: 'text_to_video', rank: 1 });
    expect(entries.every((e) => typeof e.rating === 'number' && e.modelName)).toBe(true);
  });
});

describe('喜加一', () => {
  it('Epic 只要 100% 折扣的促销，含下一期', () => {
    const offer = (startDate: string, discountPercentage: number) => ({
      promotionalOffers: [
        { startDate, endDate: '2026-11-05T16:00:00.000Z', discountSetting: { discountPercentage } },
      ],
    });
    const element = (id: string, title: string, current: unknown[], upcoming: unknown[]) => ({
      id,
      title,
      productSlug: `${id}/home`,
      keyImages: [{ type: 'OfferImageWide', url: `https://img/${id}.jpg` }],
      price: { totalPrice: { fmtPrice: { originalPrice: '¥78.00' } } },
      promotions: { promotionalOffers: current, upcomingPromotionalOffers: upcoming },
    });
    const giveaways = parseEpicFreeGames(
      JSON.stringify({
        data: {
          Catalog: {
            searchStore: {
              elements: [
                element('a', '《免费游戏》', [offer('2026-10-22T15:00:00.000Z', 0)], []),
                element('b', '打折游戏', [offer('2026-10-22T15:00:00.000Z', 50)], []),
                element('c', '下周免费', [], [offer('2026-10-29T15:00:00.000Z', 0)]),
              ],
            },
          },
        },
      }),
    );
    expect(giveaways.map((g) => [g.title, g.url, g.startsAt?.toISOString()])).toEqual([
      ['免费游戏', 'https://store.epicgames.com/zh-CN/p/a', '2026-10-22T15:00:00.000Z'],
      ['下周免费', 'https://store.epicgames.com/zh-CN/p/c', '2026-10-29T15:00:00.000Z'],
    ]);
  });

  it('GamerPower 跳过 Epic 的条目，时间按 UTC 解析', () => {
    const row = (id: number, platforms: string, end: string) => ({
      id,
      title: `Game ${id} Giveaway`,
      worth: 'N/A',
      image: 'https://img',
      description: 'd',
      open_giveaway_url: `https://www.gamerpower.com/open/${id}`,
      published_date: '2026-10-20 10:00:00',
      platforms,
      end_date: end,
    });
    const giveaways = parseGamerPower(
      JSON.stringify([
        row(1, 'PC, Steam', '2026-11-02 23:59:00'),
        row(2, 'PC, Epic Games Store', 'N/A'),
      ]),
    );
    expect(giveaways).toMatchObject([
      { title: 'Game 1', worth: null, endsAt: new Date('2026-11-02T23:59:00Z') },
    ]);
  });
});

describe('版号', () => {
  it('列表页取批次和日期，明细表补上脚本渲染的申报类别', () => {
    expect(
      parseLicenseList(
        `<ul class="m2nrul"><li><div class="ellipsis"><a href="./gcwlyxspxx/202609/t1.html">2026年9月份国产网络游戏审批信息</a></div><span>[2026-09-30]</span></li></ul>`,
      ),
    ).toEqual([
      {
        title: '2026年9月份国产网络游戏审批信息',
        url: 'https://www.nppa.gov.cn/bsfw/jggs/yxspjg/gcwlyxspxx/202609/t1.html',
        date: '2026-09-30',
      },
    ]);
    const games = parseLicenseTable(`<table>
      <tr><td>序号</td><td>名称</td><td>申报类别</td><td>出版单位</td><td>运营单位</td><td>批复文号</td><td>出版物号</td><td>批准时间</td></tr>
      <tr><td>1</td><td>暗夜勇士 </td><script>var _sblb = '移动'; document.write("<td>" + _sblb + "</td>");</script>
        <td>杭州润趣</td><td>杭州玛伊克</td><td>国新出审〔2026〕2218号</td><td>ISBN 978-7-498-17571-7</td><td>2026年09月29日</td></tr>
    </table>`);
    expect(games).toEqual([
      {
        name: '暗夜勇士',
        category: '移动',
        publisher: '杭州润趣',
        operator: '杭州玛伊克',
        approvalNo: '国新出审〔2026〕2218号',
        isbn: 'ISBN 978-7-498-17571-7',
        approvedAt: '2026年09月29日',
      },
    ]);
  });
});

describe('财报日历', () => {
  it('取今天之前最近的两个报告期', () => {
    expect(recentPeriods('2026-10-26')).toEqual(['2026-06-30', '2026-09-30']);
    expect(recentPeriods('2026-02-01')).toEqual(['2025-09-30', '2025-12-31']);
  });

  it('巨潮：已披露取实际日期，否则取最后一次变更后的预约日期', () => {
    const entries = parsePrbook(
      JSON.stringify({
        prbookinfos: [
          {
            seccode: '002555',
            secname: '三七互娱',
            f001d_0102: '2026-09-30',
            f002d_0102: '2026-10-28',
            f003d_0102: '2026-10-30',
            f006d_0102: '',
          },
        ],
      }),
    );
    expect(entries).toMatchObject([
      {
        date: '2026-10-30',
        title: '三七互娱 2026 年三季报',
        externalId: 'cninfo:002555:2026-09-30',
      },
    ]);
  });

  it('Nasdaq：区分推算日期和公司确认的日期', () => {
    const stock = { symbol: 'MSFT', name: '微软' };
    const body = (reportText: string) => JSON.stringify({ data: { reportText } });
    expect(
      parseNasdaqEarnings(
        body('Microsoft is expected* to report earnings on  10/28/2026 after market close.'),
        stock,
      ),
    ).toMatchObject({ date: '2026-10-28', detail: { confirmed: true, timing: '盘后' } });
    expect(
      parseNasdaqEarnings(body('Microsoft is estimated to report earnings on  01/27/2027.'), stock),
    ).toMatchObject({ date: '2027-01-27', detail: { confirmed: false } });
    expect(parseNasdaqEarnings(body("hasn't provided us with the date"), stock)).toBeNull();
  });
});

describe('Artificial Analysis', () => {
  it('大模型评测取出综合指数、价格和速度，缺失或为 0（没测过）的为 null，免费档自算混合价格', () => {
    const { rows, hasMore } = parseAaLlms(
      JSON.stringify({
        tier: 'free',
        pagination: { page: 1, page_size: 200, total_pages: 4, has_more: true },
        data: [
          {
            id: 'm1',
            name: 'Model One',
            slug: 'model-one',
            model_creator: { id: 'c1', name: 'Lab' },
            evaluations: {
              artificial_analysis_intelligence_index: 71.2,
              artificial_analysis_coding_index: null,
              artificial_analysis_legal_index: 40.5,
            },
            pricing: { price_1m_input_tokens: 2, price_1m_output_tokens: 8 },
            performance: {
              median_output_tokens_per_second: 120.5,
              median_time_to_first_token_seconds: 0.6,
            },
          },
          {
            id: 'm2',
            name: 'Model Two',
            model_creator: null,
            pricing: { price_1m_input_tokens: 0, price_1m_output_tokens: 0 },
            performance: { median_output_tokens_per_second: 0 },
          },
          {
            id: 'm3',
            name: 'Model Three',
            pricing: { price_1m_blended_3_to_1: 3.5, price_1m_input_tokens: 2 },
          },
        ],
      }),
      '2026-11-06',
    );
    expect(hasMore).toBe(true);
    expect(rows[0]).toMatchObject({
      modelId: 'm1',
      creator: 'Lab',
      intelligenceIndex: 71.2,
      codingIndex: null,
      mathIndex: null,
      priceBlended: 3.5,
      outputSpeed: 120.5,
      timeToFirstToken: 0.6,
    });
    expect(rows[1]).toMatchObject({
      intelligenceIndex: null,
      priceBlended: null,
      outputSpeed: null,
    });
    expect(rows[2]).toMatchObject({ priceBlended: 3.5, priceOutput: null });
  });

  it('最后一页没有更多', () => {
    expect(parseAaLlms(JSON.stringify({ pagination: { has_more: false }, data: [] }), 'd')).toEqual(
      { rows: [], hasMore: false },
    );
  });

  it('媒体榜单按 Elo 排名，置信区间换成上下界', () => {
    const entries = parseAaMedia(
      JSON.stringify({
        tier: 'free',
        data: [
          { id: 'b', name: 'B', model_creator: { name: 'Y' }, elo: 1100, ci_95: 6, samples: 900 },
          { id: 'a', name: 'A', model_creator: { name: 'X' }, elo: 1200, ci_95: 4 },
        ],
      }),
      'text_to_image',
      '2026-11-06',
    );
    expect(entries).toMatchObject([
      {
        source: 'artificial_analysis',
        rank: 1,
        modelName: 'A',
        ratingLower: 1196,
        ratingUpper: 1204,
        votes: null,
      },
      { rank: 2, modelName: 'B', ratingLower: 1094, ratingUpper: 1106, votes: 900 },
    ]);
  });
});

describe('Steam', () => {
  it('首页取各榜单的 appid，搜索榜从图片地址取 appid', () => {
    const html = `<div id="tab_topsellers_content"><a data-ds-appid="10"></a></div>
      <div id="tab_specials_content"><a data-ds-appid="99"></a></div>
      <div id="tab_trendingfree_content"><a data-ds-appid="20"></a><a data-ds-appid="x"></a></div>`;
    expect(parseHomeTabs(html)).toEqual([10, 20]);
    expect(
      parseSearchResults(
        JSON.stringify({
          items: [
            {
              name: 'A',
              logo: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/5175310/capsule.jpg',
            },
            { name: 'B', logo: 'https://example.com/none.jpg' },
          ],
        }),
      ),
    ).toEqual([5175310]);
    expect(
      parseConcurrentRanks(JSON.stringify({ response: { ranks: [{ rank: 1, appid: 730 }] } })),
    ).toEqual([730]);
  });

  it('商店信息：中文名与英文名相同视为没有官方中文名，未发售且有 Demo 的是试玩状态', () => {
    const details = (name: string) =>
      JSON.stringify({
        5175310: {
          success: true,
          data: {
            type: 'game',
            name,
            steam_appid: 5175310,
            developers: ['Funcore Games'],
            publishers: ['Funcore Games', '2P Games'],
            genres: [{ id: '23', description: 'Indie' }],
            release_date: { coming_soon: true, date: 'Nov 10, 2026' },
            header_image: 'https://img/header.jpg',
            short_description: ' 抓学生 ',
            demos: [{ appid: 5354030, description: '' }],
          },
        },
      });
    expect(
      parseSteamApp(details('Worst Class Ever'), details('我带过的最差一届'), 5175310),
    ).toEqual({
      appId: 5175310,
      type: 'game',
      name: 'Worst Class Ever',
      nameZh: '我带过的最差一届',
      fullGameAppId: null,
      demoAppIds: [5354030],
      developers: ['Funcore Games'],
      publishers: ['Funcore Games', '2P Games'],
      genres: ['Indie'],
      status: 'demo',
      releaseDate: 'Nov 10, 2026',
      releasedOn: '2026-11-10',
      imageUrl: 'https://img/header.jpg',
      description: '抓学生',
    });
    expect(parseSteamApp(details('Same'), details('Same'), 5175310)?.nameZh).toBeNull();
    expect(parseSteamApp(JSON.stringify({ 1: { success: false } }), null, 1)).toBeNull();
  });

  it('关注数取 groupDetails 里的成员数', () => {
    const xml = `<memberList><groupID64>1</groupID64><groupDetails><groupName>x</groupName><memberCount>3811</memberCount></groupDetails><memberCount>4858</memberCount></memberList>`;
    expect(parseFollowers(xml)).toBe(3811);
    expect(parseFollowers('<html>error</html>')).toBeNull();
  });
});

describe('Steam 发售日', () => {
  it('只认精确到天的英文日期', () => {
    expect(parseReleaseDay('Nov 10, 2026')).toBe('2026-11-10');
    expect(parseReleaseDay('3 Sep, 2026')).toBe('2026-09-03');
    expect(parseReleaseDay('Q1 2027')).toBeNull();
    expect(parseReleaseDay('November 2026')).toBeNull();
    expect(parseReleaseDay('Coming soon')).toBeNull();
    expect(parseReleaseDay(null)).toBeNull();
  });
});

describe('B 站搜索', () => {
  it('从 RSSHub 搜索结果的简介里取播放量，标题加简介留作匹配', () => {
    const item = (title: string, play: string, desc: string, date: string) =>
      `<item><title><![CDATA[${title}]]></title><description><![CDATA[Length: 56:35<br>AuthorID: 546195<br>${play}<br>Danmaku: 3060 Comment: 7764<br><br>${desc}<br>Match By: description,tag]]></description><link>http://www.bilibili.com/video/av1</link><pubDate>${date}</pubDate></item>`;
    const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>x</title>${item(
      '我是奸商',
      'Play: 2098996 Favorite: 26654',
      '游戏：《深空当铺：可能是偷的》',
      'Fri, 06 Nov 2026 09:00:00 GMT',
    )}${item('没有播放量', 'Favorite: 1', '', 'Fri, 06 Nov 2026 09:00:00 GMT')}</channel></rss>`;
    const videos = parseBilibiliSearch(body);
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({
      title: '我是奸商',
      plays: 2098996,
      publishedAt: new Date('2026-11-06T09:00:00Z'),
    });
    expect(videos[0]!.text).toContain('深空当铺：可能是偷的');
  });
});

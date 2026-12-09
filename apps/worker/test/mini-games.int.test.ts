import { createDb, getMiniGameCharts, requireEnv, schema, type DbHandle } from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { miniGameIconUrl } from '@sheepfold/domain';
import { and, eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { refreshMiniGames } from '../src/mini-games';
import type { TaptapChart, TaptapChartEntry, TaptapSource } from '../src/private';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });
const day1 = new Date('2026-11-26T04:00:00Z');
const day2 = new Date('2026-11-27T04:00:00Z');

interface MiniApp {
  id: number;
  title: string;
  fans?: number;
  ai?: boolean;
  icon?: string;
}

function taptapEntry(app: MiniApp, rank: number): TaptapChartEntry {
  const platformId = String(app.id);
  return {
    rank,
    listing: {
      platform: 'taptap',
      platformId,
      name: app.title,
      url: `https://www.taptap.cn/app/${platformId}`,
      developer: null,
      releasedOn: '2026-11-18',
      tags: ['休闲'],
      aiMade: app.ai ?? false,
      iconUrl: miniGameIconUrl(app.icon),
      detail: { miniappId: `tapmc${app.id}`, labels: [] },
    },
    sample: {
      platformId,
      followers: app.fans ?? 100,
      reviews: 10,
      reservations: null,
      rating: 8.5,
    },
  };
}

type Chart = Record<number, MiniApp>;

interface GravityRow {
  rank: number;
  id: string;
  name: string;
  change?: number | string;
  publisher?: string;
  icon?: string;
}

function gravityHtml(day: string, boards: Record<string, GravityRow[]>) {
  const state = {
    ranks: Object.entries(boards).map(([type, rows]) => ({
      type,
      title: type,
      data: {
        list: rows.map((row) => ({
          ranking: row.rank,
          stat_datetime: day,
          change: row.change ?? 0,
          app_info: {
            mini_app_id: row.id,
            app_name: row.name,
            game_type_main_name: '休闲',
            publisher_name: row.publisher ?? '某发行商',
            icon_url: row.icon,
          },
        })),
      },
    })),
  };
  return `<html><script id="rank-initial-state" type="application/json">${JSON.stringify(state)}</script></html>`;
}

function fakeSites(options: {
  taptap?: Partial<Record<'new' | 'hot' | 'casual' | 'game_jam', Chart>>;
  developers?: Record<number, string>;
  gravity?: {
    day: string;
    wechat?: Record<string, GravityRow[]>;
    douyin?: Record<string, GravityRow[]>;
  };
}) {
  const calls = { multiGets: 0 };
  const charts: TaptapChart[] = ['taptap:new', 'taptap:hot', 'taptap:casual', 'taptap:game_jam'];
  const taptap: TaptapSource = {
    charts,
    createClient: () => ({
      requests: 0,
      fetchChart: async (chart) => {
        const ranks = options.taptap?.[chart.slice('taptap:'.length) as 'new'] ?? {};
        const entries = Object.entries(ranks).map(([rank, app]) => taptapEntry(app, Number(rank)));
        return { chart, entries, seen: Math.max(0, ...Object.keys(ranks).map(Number)) };
      },
      fetchDevelopers: async (ids) => {
        calls.multiGets += 1;
        return new Map(
          ids.flatMap((id) => {
            const name = options.developers?.[Number(id)];
            return name ? [[id, name] as const] : [];
          }),
        );
      },
    }),
    searchApps: async () => [],
  };
  const fetch = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'rank.gravity-engine.com') {
      const platform = url.pathname.startsWith('/wechat') ? 'wechat' : 'douyin';
      const boards = options.gravity?.[platform];
      return new Response(boards ? gravityHtml(options.gravity!.day, boards) : '<html></html>');
    }
    return new Response('not found', { status: 404 });
  };
  return { fetch, taptap, calls };
}

async function run(task: 'taptap' | 'gravity', at: Date, sites: ReturnType<typeof fakeSites>) {
  await refreshMiniGames(
    {
      db: handle.db,
      logger,
      ctx: { rsshubBaseUrl: 'http://rsshub.test', fetch: sites.fetch },
      taptap: sites.taptap,
      now: () => at,
      pauseMs: 0,
    },
    task,
  );
}

async function rankOf(chart: string, platformId: string) {
  const [row] = await handle.db
    .select({ rank: schema.miniGameRanks.rank })
    .from(schema.miniGameRanks)
    .where(
      and(eq(schema.miniGameRanks.chart, chart), eq(schema.miniGameRanks.platformId, platformId)),
    );
  return row?.rank;
}

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.miniGames}, ${schema.miniGameListings}, ${schema.miniGameRanks}, ${schema.miniGameSamples} restart identity cascade`,
  );
});

describe('小游戏', () => {
  it('几个平台上名字统一全半角、大小写后一样的合成一款，开发商和标签以 TapTap 的为准', async () => {
    await run(
      'gravity',
      day1,
      fakeSites({
        gravity: {
          day: '2026-11-26',
          wechat: {
            popularity: [
              { rank: 1, id: 'wx1', name: '羊了个羊：星球', publisher: '发行商甲' },
              { rank: 2, id: 'wx2', name: 'ABC消消乐' },
            ],
          },
          douyin: {
            popularity: [
              { rank: 1, id: 'tt1', name: '羊了个羊:星球' },
              { rank: 2, id: 'tt2', name: 'abc 消消乐' },
              { rank: 3, id: 'tt3', name: '别的游戏' },
            ],
          },
        },
      }),
    );
    const games = await handle.db.select().from(schema.miniGames);
    expect(games.map((game) => game.name).sort()).toEqual([
      'ABC消消乐',
      '别的游戏',
      '羊了个羊：星球',
    ]);
    const listings = await handle.db.select().from(schema.miniGameListings);
    const gameOf = (id: string) => listings.find((listing) => listing.platformId === id)?.gameId;
    expect(gameOf('wx1')).toBe(gameOf('tt1'));
    expect(gameOf('wx2')).toBe(gameOf('tt2'));
    expect(games.find((game) => game.id === gameOf('wx1'))?.developer).toBe('发行商甲');

    await run(
      'taptap',
      day1,
      fakeSites({
        taptap: { new: { 2: { id: 100, title: '羊了个羊：星球', ai: true } } },
        developers: { 100: '某工作室' },
      }),
    );
    const after = await handle.db.select().from(schema.miniGames);
    expect(after).toHaveLength(3);
    expect(after.find((game) => game.id === gameOf('wx1'))).toMatchObject({
      developer: '某工作室',
      tags: ['休闲'],
      aiMade: true,
    });
    expect(await handle.db.select().from(schema.miniGameListings)).toHaveLength(6);
  });

  it('同一天抓几次的取最好的名次，采样以最后一次为准；知道开发商的不再查', async () => {
    const a = (fans: number) => ({ id: 1, title: '小游戏甲', fans });
    const sites = (rank: number, fans: number) =>
      fakeSites({
        taptap: { new: { [rank]: a(fans), 20: { id: 2, title: '小游戏乙' } } },
        developers: { 1: '甲工作室', 2: '乙工作室' },
      });
    const first = sites(4, 100);
    await run('taptap', day1, first);
    await run('taptap', new Date(day1.getTime() + 3 * 3600_000), sites(1, 150));
    const third = sites(6, 160);
    await run('taptap', new Date(day1.getTime() + 6 * 3600_000), third);
    expect(await rankOf('taptap:new', '1')).toBe(1);
    expect(await rankOf('taptap:new', '2')).toBe(20);
    const [sample] = await handle.db
      .select()
      .from(schema.miniGameSamples)
      .where(eq(schema.miniGameSamples.platformId, '1'));
    expect(sample).toMatchObject({ day: '2026-11-26', followers: 160, rating: 8.5 });
    expect(first.calls.multiGets).toBe(1);
    expect(third.calls.multiGets).toBe(0);
  });

  it('图标以 TapTap 的为准：TapTap 给了就覆盖，微信、抖音的只在还没有图标时补上', async () => {
    const gravity = (day: string, suffix: string) =>
      fakeSites({
        gravity: {
          day,
          wechat: {
            popularity: [
              {
                rank: 1,
                id: 'wx1',
                name: '羊了个羊：星球',
                icon: `https://g.test/wx1${suffix}.png`,
              },
              { rank: 2, id: 'wx2', name: 'ABC消消乐' },
            ],
          },
          douyin: {
            popularity: [
              {
                rank: 1,
                id: 'tt1',
                name: '羊了个羊:星球',
                icon: `https://g.test/tt1${suffix}.png`,
              },
              { rank: 2, id: 'tt2', name: 'abc 消消乐', icon: `https://g.test/tt2${suffix}.png` },
            ],
          },
        },
      });
    const iconOf = async (name: string) =>
      (await handle.db.select().from(schema.miniGames)).find((game) => game.name === name)?.iconUrl;

    await run('gravity', day1, gravity('2026-11-26', ''));
    expect(await iconOf('羊了个羊：星球')).toBe('https://g.test/wx1.png');
    expect(await iconOf('ABC消消乐')).toBe('https://g.test/tt2.png');

    const taptapIcon = 'https://img-tc.tapimg.com/market/images/a.png/_tap_appicon.jpg';
    await run(
      'taptap',
      day1,
      fakeSites({
        taptap: {
          hot: {
            1: { id: 100, title: '羊了个羊：星球', icon: taptapIcon },
            2: { id: 101, title: 'ABC消消乐' },
          },
        },
      }),
    );
    expect(await iconOf('羊了个羊：星球')).toBe(taptapIcon);
    expect(await iconOf('ABC消消乐')).toBe('https://g.test/tt2.png');

    await run('gravity', day2, gravity('2026-11-27', '-v2'));
    expect(await iconOf('羊了个羊：星球')).toBe(taptapIcon);
    expect(await iconOf('ABC消消乐')).toBe('https://g.test/tt2.png');

    const hot = (await getMiniGameCharts(handle.db)).find((chart) => chart.chart === 'taptap:hot');
    expect(hot?.games.map((game) => [game.name, game.iconUrl])).toEqual([
      ['羊了个羊：星球', taptapIcon],
      ['ABC消消乐', 'https://g.test/tt2.png'],
    ]);
  });

  it('列表只看最近一轮抓到的名次，走势图留当天最好的', async () => {
    const A = { id: 1, title: '甲' };
    const B = { id: 2, title: '乙' };
    const C = { id: 3, title: '丙' };
    await run('taptap', day1, fakeSites({ taptap: { hot: { 3: A, 5: B } } }));
    const later = new Date(day1.getTime() + 3 * 3_600_000);
    await run('taptap', later, fakeSites({ taptap: { hot: { 3: C, 6: A } } }));

    const hot = (await getMiniGameCharts(handle.db)).find((list) => list.chart === 'taptap:hot');
    expect(hot?.games.map((game) => [game.position, game.name, game.rank])).toEqual([
      [1, '丙', 3],
      [2, '甲', 6],
    ]);
    const [best] = await handle.db
      .select({ rank: schema.miniGameRanks.rank })
      .from(schema.miniGameRanks)
      .where(
        and(eq(schema.miniGameRanks.chart, 'taptap:hot'), eq(schema.miniGameRanks.platformId, '1')),
      );
    expect(best?.rank).toBe(3);
  });

  it('榜单的名次变化：引力引擎按平台给的变化算，TapTap 和前一天的名次比', async () => {
    const A = { id: 1, title: '甲' };
    const B = { id: 2, title: '乙' };
    const C = { id: 3, title: '丙' };
    const E = { id: 5, title: '戊' };
    const chartOf = async (chart: string) =>
      (await getMiniGameCharts(handle.db)).find((list) => list.chart === chart);
    const previous = (list: Awaited<ReturnType<typeof chartOf>>) =>
      Object.fromEntries(list?.games.map((game) => [game.name, game.previousRank]) ?? []);

    await run('taptap', day1, fakeSites({ taptap: { new: { 1: A, 2: B, 35: E } } }));
    expect(previous(await chartOf('taptap:new'))).toEqual({
      甲: undefined,
      乙: undefined,
      戊: undefined,
    });

    await run('taptap', day2, fakeSites({ taptap: { new: { 1: C, 2: A, 22: E } } }));
    const taptap = await chartOf('taptap:new');
    expect(taptap?.day).toBe('2026-11-27');
    expect(previous(taptap)).toEqual({ 丙: null, 甲: 1, 戊: 35 });

    await run(
      'gravity',
      day2,
      fakeSites({
        gravity: {
          day: '2026-11-27',
          douyin: {
            fresh_game: [
              { rank: 1, id: 'tt1', name: '老游戏', change: 0 },
              { rank: 2, id: 'tt2', name: '新游戏', change: '新进榜' },
              { rank: 3, id: 'tt3', name: '升得快', change: 12 },
            ],
          },
        },
      }),
    );
    expect(previous(await chartOf('douyin:new'))).toEqual({ 老游戏: 1, 新游戏: null, 升得快: 15 });
  });
});

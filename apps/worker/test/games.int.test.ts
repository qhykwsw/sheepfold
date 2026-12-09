import {
  completeFetchRun,
  createDb,
  gameObservations,
  getGameCoverFile,
  getGameDetail,
  linkGameMentions,
  listIndieGames,
  listMajorGames,
  requireEnv,
  saveGameKind,
  saveSteamGame,
  schema,
  startFetchRun,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { createMajorStudioMatcher, MajorStudiosConfig, type SourceSeed } from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { findCovers } from '../src/game-covers';
import type { TaptapSource } from '../src/private';
import { checkGameMentions } from '../src/game-mentions';
import { findSteamMatch } from '../src/game-steam';
import {
  refreshGames,
  sampleBilibili,
  sampleFollowers,
  samplePlayers,
  type GameJobDeps,
} from '../src/games';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });
const now = new Date('2026-11-09T12:00:00Z');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function app(appId: number, data: Record<string, unknown>) {
  return { [appId]: { success: true, data: { steam_appid: appId, ...data } } };
}

const APPS: Record<number, (chinese: boolean) => Record<string, unknown>> = {
  9001: () => ({ type: 'demo', name: 'Worst Class Ever Demo', fullgame: { appid: '9000' } }),
  9000: (chinese) => ({
    type: 'game',
    name: chinese ? '我带过的最差一届' : 'Worst Class Ever',
    developers: ['Funcore Games'],
    publishers: ['Funcore Games'],
    genres: [{ description: 'Indie' }],
    release_date: { coming_soon: true, date: 'Nov 10, 2026' },
    demos: [{ appid: 9001 }],
  }),
  7001: () => ({ type: 'game', name: 'Big Shooter', publishers: ['Electronic Arts'] }),
  7002: () => ({
    type: 'game',
    name: 'Mega Shooter',
    developers: ['TiMi Studio Group'],
    publishers: ['Level Infinite'],
  }),
  8001: () => ({ type: 'application', name: 'Wallpaper Tool' }),
  5159870: (chinese) => ({
    type: 'game',
    name: chinese ? '大海捞针模拟器' : 'Needle In A Haystack Simulator',
    developers: ['Studio Bitdot'],
    publishers: ['Polden Publishing'],
    release_date: { coming_soon: true, date: 'Q1 2027' },
    short_description: '在草堆里找针',
  }),
  5085740: () => ({ type: 'game', name: 'Needle In A Haystack', developers: ['Clone Inc'] }),
  3527290: () => ({ type: 'game', name: 'PEAK', developers: ['Aggro Crab', 'Landfall'] }),
  3506430: () => ({ type: 'game', name: 'Peak', developers: ['Someone Else'] }),
  292030: (chinese) => ({
    type: 'game',
    name: chinese ? '巫师3：狂猎 — 重制版' : 'The Witcher 3: Wild Hunt — Remastered',
    developers: ['CD PROJEKT RED'],
  }),
  5000001: () => ({
    type: 'game',
    name: 'The Witcher 3: Wild Hunt Fan Tribute',
    developers: ['Fan'],
  }),
  4348910: (chinese) => ({
    type: 'game',
    name: chinese ? '深空当铺：可能是偷的' : 'Probably Stolen',
    developers: ['Questing Goose Studio'],
    publishers: ['tinyBuild'],
  }),
};

const steam = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input));
  const appId = Number(url.searchParams.get('appids') ?? url.searchParams.get('appid'));
  const chinese = url.searchParams.get('l') === 'schinese';
  if (url.hostname === 'store.steampowered.com' && url.pathname === '/') {
    return new Response(
      `<div id="tab_newreleases_content"><a data-ds-appid="7001"></a><a data-ds-appid="7002"></a><a data-ds-appid="8001"></a></div>
       <div id="tab_trendingfree_content"><a data-ds-appid="9001"></a></div>`,
    );
  }
  if (url.hostname === 'rsshub.test' && url.pathname.startsWith('/bilibili/vsearch/')) {
    return new Response(bilibiliSearch(decodeURIComponent(url.pathname.split('/')[3]!)));
  }
  if (url.pathname === '/search/results/') return json({ items: [] });
  if (url.pathname.includes('GetGamesByConcurrentPlayers'))
    return json({ response: { ranks: [] } });
  if (url.pathname === '/api/appdetails') {
    const data = APPS[appId];
    return json(data ? app(appId, data(chinese)) : { [appId]: { success: false } });
  }
  if (url.pathname.includes('SearchSuggestions')) {
    const { search_term: term } = JSON.parse(url.searchParams.get('input_json')!) as {
      search_term: string;
    };
    searchedTerms.push(term);
    const item = (appid: number, name: string) => ({ appid, type: 0, name });
    return json({
      response: {
        store_items: term.startsWith('Needle')
          ? [item(5085740, 'Needle In A Haystack'), item(5159870, 'Needle In A Haystack Simulator')]
          : [],
      },
    });
  }
  if (url.hostname === 'api.rawg.io' && url.pathname === '/api/games') {
    const found = url.searchParams.get('search') === 'Grand Theft Auto VI';
    return json({
      results: found
        ? [
            {
              id: 452634,
              name: 'Grand Theft Auto VI',
              slug: 'grand-theft-auto-vi',
              released: '2026-11-19',
              background_image: 'https://media.rawg.io/media/games/abc/gta6.jpg',
              platforms: [{ platform: { name: 'PlayStation 5' } }],
            },
          ]
        : [],
    });
  }
  if (url.href === 'https://media.rawg.io/media/resize/640/-/games/abc/gta6.jpg') {
    return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
      headers: { 'content-type': 'image/jpeg' },
    });
  }
  if (url.pathname.includes('GetNumberOfCurrentPlayers')) {
    if (appId === 9001) return json({ response: { result: 1, player_count: 6250 } });
    if (appId === 7002) return json({ response: { result: 1, player_count: 40_000 } });
    if (appId === 9000) return new Response('', { status: 404 });
    return json({ response: { result: 42 } });
  }
  return new Response('not found', { status: 404 });
});
const searchedTerms: string[] = [];

const bilibiliKeywords: string[] = [];
function bilibiliSearch(keyword: string) {
  bilibiliKeywords.push(keyword);
  const item = (title: string, plays: number, desc: string, at: Date) =>
    `<item><title><![CDATA[${title}]]></title><description><![CDATA[Play: ${plays} Favorite: 1<br>${desc}]]></description><link>http://www.bilibili.com/video/av${plays}</link><pubDate>${at.toUTCString()}</pubDate></item>`;
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${[
    item('老师抓学生太好笑了', 2_400_000, '游戏：《我带过的最差一届》', daysAgo(2)),
    item('我带过的最差一届 首发', 5_000_000, '', daysAgo(40)),
    item('今日新游速报', 3_000_000, '各种游戏', daysAgo(1)),
  ].join('')}</channel></rss>`;
}

const studios = createMajorStudioMatcher(
  MajorStudiosConfig.parse({
    studios: [
      {
        slug: 'tencent',
        name: '腾讯',
        names: ['Tencent', 'Level Infinite', 'TiMi Studio Group'],
        fiscalYear: '2025',
        revenue: '7517.66 亿元人民币',
        revenueUsd: 105,
        source: 'https://example.com/tencent',
      },
      {
        slug: 'electronic-arts',
        name: '艺电',
        names: ['Electronic Arts'],
        fiscalYear: '2026',
        revenue: '75 亿美元',
        revenueUsd: 7.5,
        source: 'https://example.com/ea',
      },
    ],
  }),
);

const llm = {
  judgeGame: vi.fn(
    async (game: {
      name: string;
      steam: { developers: readonly string[]; publishers: readonly string[] } | null;
    }) => ({
      type: 'game' as const,
      developers: [...(game.steam?.developers ?? [])],
      publishers: [
        ...(game.steam?.publishers ?? (game.name === 'Tencent Mystery' ? ['Tencent'] : [])),
      ],
      idle: false,
      released: null,
      reason: '测试',
    }),
  ),
  writeGameBlurb: vi.fn(async () => '一句话原因'),
  pickMainGames: vi.fn(
    async (
      _itemId: number,
      input: { summary: string | null; games: readonly { name: string }[] },
    ) =>
      input.games.flatMap((g, index) =>
        input.summary?.includes(`主角：${g.name}。`) ? [index] : [],
      ),
  ),
  matchGameEntry: vi.fn(
    async (input: { target: string; candidates: readonly { developers: readonly string[] }[] }) => {
      if (input.target !== 'steam') return input.candidates.length > 0 ? 0 : null;
      const index = input.candidates.findIndex((c) =>
        c.developers.some((d) => ['Studio Bitdot', 'Aggro Crab', 'CD PROJEKT RED'].includes(d)),
      );
      return index < 0 ? null : index;
    },
  ),
};

const taptap: TaptapSource = {
  charts: [],
  createClient: () => {
    throw new Error('这里不抓 TapTap 的榜单');
  },
  searchApps: async (keyword) =>
    keyword === '蓝色星原：旅谣'
      ? [
          {
            id: 593829,
            title: '蓝色星原：旅谣',
            developers: ['蛮奈网络'],
            bannerUrl: 'https://img-tc.tapimg.com/market/images/b.jpg/_tap_banner_m.jpg',
            iconUrl: 'https://img-tc.tapimg.com/market/images/i.png/_tap_appicon.jpg',
            url: 'https://www.taptap.cn/app/593829',
          },
          {
            id: 1,
            title: '蓝色星原：旅谣 云游戏',
            developers: [],
            bannerUrl: null,
            iconUrl: null,
            url: 'https://www.taptap.cn/app/1',
          },
        ]
      : [
          {
            id: 2,
            title: '别的游戏',
            developers: [],
            bannerUrl: null,
            iconUrl: 'https://img-tc.tapimg.com/x.png',
            url: 'https://www.taptap.cn/app/2',
          },
        ],
};

const deps: GameJobDeps = {
  db: undefined as never,
  logger,
  ctx: { rsshubBaseUrl: 'http://rsshub.test', fetch: steam as unknown as typeof fetch },
  taptap,
  llm,
  studios,
  now: () => now,
  bilibiliPauseMs: 0,
};

function seed(slug: string, name = slug): SourceSeed {
  return {
    slug,
    name,
    type: slug.startsWith('video') ? 'hotlist' : 'media',
    domains: [],
    tier: 'B',
    language: 'en',
    intervalMinutes: 60,
    enabled: true,
    config: { kind: 'rss', url: `https://${slug}.test/rss` },
  };
}

async function addItem(
  slug: string,
  title = 'Needle In A Haystack Simulator goes viral',
  extra: { summaryZh?: string; body?: string } = {},
): Promise<number> {
  const [source] = await handle.db
    .select({ id: schema.sources.id })
    .from(schema.sources)
    .where(eq(schema.sources.slug, slug));
  const runId = await startFetchRun(handle.db, {
    sourceId: source!.id,
    configId: null,
    trigger: 'manual',
    startedAt: now,
  });
  const externalId = `${slug}-${Math.random()}`;
  await completeFetchRun(handle.db, {
    runId,
    sourceId: source!.id,
    finishedAt: now,
    fetched: [
      {
        externalId,
        url: `https://${slug}.test/${externalId}`,
        title,
        summary: null,
        content: null,
        author: null,
        publishedAt: now,
        raw: {},
      },
    ],
  });
  const [row] = await handle.db
    .update(schema.items)
    .set({ summaryZh: extra.summaryZh ?? null, body: extra.body ?? null })
    .where(eq(schema.items.externalId, externalId))
    .returning({ id: schema.items.id });
  return row!.id;
}

const mention = (name: string, nameZh: string | null = null, main: boolean | null = true) => ({
  name,
  nameZh,
  steamAppId: null,
  main,
});

async function gameRow(name: string) {
  const [row] = await handle.db.select().from(schema.games).where(eq(schema.games.name, name));
  return row!;
}

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
  deps.db = handle.db;
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.games}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources}, ${schema.steamApps} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [
    seed('m1'),
    seed('m2'),
    seed('m3'),
    seed('m4'),
    seed('gamelook', 'GameLook'),
    seed('wechat-gamelook', '公众号：GameLook'),
    seed('video1'),
  ]);
  searchedTerms.length = 0;
  vi.clearAllMocks();
});

describe('独立游戏和大厂游戏专栏', () => {
  it('Demo 换成本体按在线人数上榜；媒体报道达标的按名字找到商店页；大厂游戏进大厂专栏，软件两边都不收', async () => {
    for (const slug of ['m1', 'm2', 'm3', 'm4']) {
      await linkGameMentions(handle.db, await addItem(slug), [
        mention('Needle In A Haystack Simulator', '大海捞针模拟器'),
      ]);
    }

    await refreshGames(deps);
    const needle = await gameRow('Needle In A Haystack Simulator');
    expect(needle).toMatchObject({ steamAppId: 5159870, kind: 'indie', nameZh: '大海捞针模拟器' });
    expect(searchedTerms).toEqual(['Needle In A Haystack Simulator', '大海捞针模拟器']);
    expect(llm.matchGameEntry).toHaveBeenCalledTimes(1);

    await samplePlayers(deps);
    await refreshGames(deps);

    const kinds = await handle.db
      .select({
        name: schema.games.name,
        kind: schema.games.kind,
        majorStudio: schema.games.majorStudio,
        judgeReason: schema.games.judgeReason,
      })
      .from(schema.games)
      .orderBy(schema.games.name);
    expect(kinds).toEqual([
      {
        name: 'Big Shooter',
        kind: 'major',
        majorStudio: 'electronic-arts',
        judgeReason: '发行商属于艺电',
      },
      {
        name: 'Mega Shooter',
        kind: 'major',
        majorStudio: 'tencent',
        judgeReason: '开发商属于腾讯',
      },
      expect.objectContaining({ name: 'Needle In A Haystack Simulator', kind: 'indie' }),
      {
        name: 'Wallpaper Tool',
        kind: 'other',
        majorStudio: null,
        judgeReason: '不是游戏（Steam 类型 application）',
      },
      expect.objectContaining({ name: 'Worst Class Ever', kind: 'indie' }),
    ]);

    const indie = await listIndieGames(handle.db, now);
    expect(indie.current.map((g) => g.name)).toEqual([
      'Worst Class Ever',
      'Needle In A Haystack Simulator',
    ]);
    expect(indie.current[0]!.signals.filter((s) => s.qualified)).toEqual([
      { signal: 'players', value: 6250, multiple: 1.25, qualified: true },
    ]);
    expect(indie.current[1]!.signals.find((s) => s.signal === 'media')).toMatchObject({
      value: 4,
      qualified: true,
    });
    const major = await listMajorGames(handle.db, now);
    expect(major.current.map((g) => [g.name, g.judgeReason])).toEqual([
      ['Mega Shooter', '开发商属于腾讯'],
    ]);
    expect(major.current[0]!.signals.map((s) => s.signal)).toEqual(['players', 'media']);
    expect(
      [...indie.current, ...major.current].every(
        (g) => g.blurb === '一句话原因' && g.firstListedAt,
      ),
    ).toBe(true);
    expect(llm.writeGameBlurb).toHaveBeenCalledWith(
      expect.objectContaining({
        column: '独立游戏',
        name: 'Needle In A Haystack Simulator',
        reports: expect.arrayContaining([
          { title: 'Needle In A Haystack Simulator goes viral', summary: null },
        ]),
      }),
    );
  });

  it('不再达标的游戏移到近期上过榜；改分到大厂的撤掉在榜', async () => {
    for (const slug of ['m1', 'm2', 'm3', 'm4']) {
      await linkGameMentions(handle.db, await addItem(slug), [
        mention('Needle In A Haystack Simulator'),
      ]);
    }
    await refreshGames(deps);
    expect((await listIndieGames(handle.db, now)).current).toHaveLength(1);

    const needle = await gameRow('Needle In A Haystack Simulator');
    await saveGameKind(handle.db, needle.id, {
      kind: 'major',
      majorStudio: 'tencent',
      reason: '重判',
    });
    expect((await gameRow('Needle In A Haystack Simulator')).listed).toBe(false);
    await saveGameKind(handle.db, needle.id, { kind: 'indie', majorStudio: null, reason: '测试' });

    const mid = new Date(now.getTime() + 20 * 86_400_000);
    await refreshGames({ ...deps, now: () => mid });
    const later = new Date(now.getTime() + 31 * 86_400_000);
    await refreshGames({ ...deps, now: () => later });
    const { current, recent } = await listIndieGames(handle.db, later);
    expect(current).toEqual([]);
    expect(recent.map((g) => g.name)).toEqual(['Needle In A Haystack Simulator']);
  });

  it('区分大厂之前分成独立游戏的，有商店页的达标时按大厂名单改过来', async () => {
    const [legacy] = await handle.db
      .insert(schema.games)
      .values({
        name: 'Old Shooter',
        nameKeys: ['oldshooter'],
        steamAppId: 7100,
        steamCheckedAt: now,
        publishers: ['Level Infinite'],
        kind: 'indie',
        listed: true,
      })
      .returning({ id: schema.games.id });
    for (const slug of ['m1', 'm2', 'm3', 'm4']) {
      await linkGameMentions(handle.db, await addItem(slug, `Old Shooter 新赛季 ${slug}`), [
        mention('Old Shooter'),
      ]);
    }
    await refreshGames(deps);
    expect(await gameRow('Old Shooter')).toMatchObject({
      id: legacy!.id,
      kind: 'major',
      majorStudio: 'tencent',
      judgeReason: '发行商属于腾讯',
      listed: false,
    });
    expect(llm.judgeGame).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Old Shooter' }),
    );
  });

  it('B 站按中文名搜索，只统计最近 30 天、标题或简介提到它的视频播放；大厂游戏不搜', async () => {
    await refreshGames(deps);
    bilibiliKeywords.length = 0;
    await sampleBilibili(deps);
    expect(bilibiliKeywords).toEqual(['我带过的最差一届']);
    await refreshGames(deps);
    const [game] = await handle.db
      .select({ signals: schema.games.signals, listed: schema.games.listed })
      .from(schema.games)
      .where(eq(schema.games.steamAppId, 9000));
    expect(game!.signals.find((s) => s.signal === 'bilibili')).toMatchObject({
      value: 2_400_000,
      qualified: true,
    });
    expect(game!.listed).toBe(true);
  });
});

describe('关注数', () => {
  it('每批最多 50 分钟，接着采今天没采过的，取不到的最后重试一次，被限流的留给下一批；第二天按上次采的先后重来', async () => {
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
    await handle.db.insert(schema.games).values([
      ...[101, 102, 103, 104].map((id) => ({
        name: `Indie ${id}`,
        kind: 'indie' as const,
        steamAppId: id,
        lastSeenOnSteamAt: now,
      })),
      { name: 'Major', kind: 'major' as const, steamAppId: 201, lastSeenOnSteamAt: now },
      {
        name: 'Old Indie',
        kind: 'indie' as const,
        steamAppId: 105,
        lastSeenOnSteamAt: daysAgo(20),
      },
    ]);
    let clock = now;
    let limited = 2;
    const fetched: number[] = [];
    const followers = vi.fn(async (url: string) => {
      const appId = Number(new URL(url).pathname.split('/')[2]);
      fetched.push(appId);
      clock = new Date(clock.getTime() + 10 * 60_000);
      if (appId === 102 && limited > 0) {
        limited -= 1;
        return new Response('', { status: 429 });
      }
      if (appId === 104) return new Response('<html></html>');
      return new Response(
        `<memberList><groupDetails><memberCount>${appId * 10}</memberCount></groupDetails></memberList>`,
      );
    });
    const run = async (at: Date) => {
      clock = at;
      fetched.length = 0;
      await sampleFollowers({
        ...deps,
        ctx: { ...deps.ctx, fetch: followers as unknown as typeof fetch },
        now: () => clock,
      });
      return [...fetched];
    };
    const values = async () =>
      (
        await handle.db
          .select({ value: schema.gameSamples.value })
          .from(schema.gameSamples)
          .where(eq(schema.gameSamples.metric, 'followers'))
          .orderBy(schema.gameSamples.value)
      ).map((s) => s.value);

    expect(await run(now)).toEqual([101, 102, 103, 104, 102]);
    expect(await values()).toEqual([1010, 1030]);
    expect(await run(new Date(now.getTime() + 90 * 60_000))).toEqual([102, 104, 104]);
    expect(await values()).toEqual([1010, 1020, 1030]);
    expect(await run(new Date(now.getTime() + 150 * 60_000))).toEqual([]);
    expect(await run(new Date('2026-11-09T16:30:00Z'))).toEqual([101, 103, 102, 104, 104]);
  });
});

describe('媒体计数', () => {
  it('标题点名且只关联这一款的直接算；同一家媒体的两个渠道算一家；续作、顺带提到的不算；其余问模型', async () => {
    const [sts] = await handle.db
      .insert(schema.games)
      .values({
        name: 'Slay the Spire',
        nameZh: '杀戮尖塔',
        nameKeys: ['slaythespire', '杀戮尖塔'],
      })
      .returning({ id: schema.games.id });
    const link = async (
      slug: string,
      title: string,
      games: ReturnType<typeof mention>[],
      summaryZh?: string,
    ) => {
      const itemId = await addItem(slug, title, { summaryZh });
      await linkGameMentions(handle.db, itemId, games);
      return itemId;
    };
    await link('gamelook', '《杀戮尖塔》1.1.3 版本更新', [mention('Slay the Spire', '杀戮尖塔')]);
    await link('wechat-gamelook', '《杀戮尖塔》新模式上线', [
      mention('Slay the Spire', '杀戮尖塔'),
    ]);
    const sequel = await link(
      'm1',
      '《杀戮尖塔2》为什么口碑与热度反差这么大？',
      [mention('Slay the Spire', '杀戮尖塔')],
      '主角：Slay the Spire 2。',
    );
    const roundup = await link(
      'm2',
      '本周值得关注的卡牌游戏',
      [mention('Slay the Spire', '杀戮尖塔'), mention('Balatro', '小丑牌')],
      '主角：Slay the Spire。',
    );
    await link('m3', '卡牌构筑游戏还能怎么做', [mention('Slay the Spire', '杀戮尖塔', false)]);
    await link('video1', '《杀戮尖塔》速通', [mention('Slay the Spire', '杀戮尖塔')]);

    expect(await checkGameMentions(deps, now)).toBe(7);
    expect(llm.pickMainGames).toHaveBeenCalledTimes(2);
    expect(llm.pickMainGames).toHaveBeenCalledWith(
      roundup,
      expect.objectContaining({
        games: [
          { name: 'Slay the Spire', nameZh: '杀戮尖塔' },
          { name: 'Balatro', nameZh: '小丑牌' },
        ],
      }),
    );

    const observations = (await gameObservations(handle.db, [sts!.id], now)).get(sts!.id)!;
    expect(new Set(observations.media.map((m) => m.outlet))).toEqual(new Set(['gamelook', 'm2']));
    const detail = await getGameDetail(handle.db, sts!.id, now);
    expect(detail!.mentions.find((m) => m.id === sequel)?.counted).toBe(false);
    expect(await checkGameMentions(deps, now)).toBe(0);
  });
});

describe('封面图', () => {
  it('没有 Steam 头图的按 TapTap、RAWG 的顺序找；RAWG 的图存进库里；都没有的一天后再找', async () => {
    const insert = (name: string, nameZh: string | null, kind: 'indie' | 'major') =>
      handle.db
        .insert(schema.games)
        .values({ name, nameZh, kind, listed: true, nameKeys: [] })
        .returning({ id: schema.games.id })
        .then(([row]) => row!.id);
    const blue = await insert('Blue Protocol: Star Resonance', '蓝色星原：旅谣', 'indie');
    const gta = await insert('Grand Theft Auto VI', null, 'major');
    const none = await insert('Nowhere To Be Found', null, 'indie');

    expect(await findCovers({ ...deps, rawgApiKey: 'test-key' }, now)).toEqual({
      checked: 3,
      found: 2,
    });
    const row = async (id: number) =>
      (await handle.db.select().from(schema.games).where(eq(schema.games.id, id)))[0]!;
    expect(await row(blue)).toMatchObject({
      imageSource: 'taptap',
      imageUrl: 'https://img-tc.tapimg.com/market/images/b.jpg/_tap_banner_m.jpg',
    });
    expect(await row(gta)).toMatchObject({
      imageSource: 'rawg',
      imageUrl: 'https://media.rawg.io/media/games/abc/gta6.jpg',
    });
    const file = await getGameCoverFile(handle.db, gta);
    expect(file?.contentType).toBe('image/jpeg');
    expect([...file!.data]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(await row(none)).toMatchObject({ imageUrl: null, imageSource: null });
    expect((await row(none)).coverCheckedAt).not.toBeNull();

    expect(await findCovers({ ...deps, rawgApiKey: 'test-key' }, now)).toEqual({
      checked: 0,
      found: 0,
    });

    await saveSteamGame(
      handle.db,
      {
        appId: 3240220,
        demoAppIds: [],
        name: 'Grand Theft Auto VI',
        nameZh: null,
        developers: ['Rockstar North'],
        publishers: ['Rockstar Games'],
        genres: [],
        status: 'upcoming',
        releaseDate: null,
        releasedOn: null,
        imageUrl: 'https://shared.akamai.steamstatic.com/header.jpg',
        description: null,
      },
      now,
      { gameId: gta },
    );
    expect(await row(gta)).toMatchObject({ imageSource: 'steam' });
    expect(await getGameCoverFile(handle.db, gta)).toBeUndefined();
  });
});

describe('对商店页', () => {
  it('游戏库里一个名字对上多款时，按报道里出现的开发商取，再让模型核一次', async () => {
    await handle.db.insert(schema.steamApps).values([
      {
        appId: 3527290,
        name: 'PEAK',
        nameKeys: ['peak'],
        developers: ['Aggro Crab', 'Landfall'],
        reviewCount: 100,
        firstSeenOn: '2025-06-16',
      },
      {
        appId: 3506430,
        name: 'Peak',
        nameKeys: ['peak'],
        developers: ['Someone Else'],
        reviewCount: 5000,
        firstSeenOn: '2025-06-01',
      },
    ]);
    const itemId = await addItem('m1', 'PEAK 销量破千万', {
      summaryZh: 'Aggro Crab 和 Landfall 合作的登山游戏《PEAK》销量破千万',
    });
    const [game] = await linkGameMentions(handle.db, itemId, [mention('PEAK')]);
    await checkGameMentions(deps, now);
    const row = await gameRow('PEAK');
    const match = await findSteamMatch(deps, { ...row, id: game! });
    expect(match).toMatchObject({ appId: 3527290, via: 'catalog' });
    expect(searchedTerms).toEqual([]);
  });

  it('条目里有 Steam 链接（含新闻页）的直接用它的 appid，按名字认出的游戏补上 appid', async () => {
    await handle.db.insert(schema.steamApps).values({
      appId: 4348910,
      name: '深空当铺：可能是偷的',
      nameEn: 'Probably Stolen',
      nameKeys: ['深空当铺可能是偷的', 'probablystolen'],
      firstSeenOn: '2025-01-01',
    });
    const itemId = await addItem('m1', '《深空当铺》更新', {
      body: '详见 https://store.steampowered.com/news/app/4348910/view/123',
    });
    const [game] = await linkGameMentions(handle.db, itemId, [mention('深空当铺：可能是偷的')]);
    const row = await gameRow('深空当铺：可能是偷的');
    expect(await findSteamMatch(deps, { ...row, id: game! })).toMatchObject({
      appId: 4348910,
      via: 'link',
    });
    expect(llm.matchGameEntry).not.toHaveBeenCalled();

    await linkGameMentions(handle.db, await addItem('m2', '深空当铺：可能是偷的 评测'), [
      { ...mention('深空当铺：可能是偷的'), steamAppId: 4348910 },
    ]);
    expect(await gameRow('深空当铺：可能是偷的')).toMatchObject({
      id: game,
      steamAppId: 4348910,
      steamCheckedAt: null,
    });
  });

  it('Steam 上的名字多了版本词的，在游戏库里按名字包含找，模型核过才用', async () => {
    await handle.db.insert(schema.steamApps).values([
      {
        appId: 292030,
        name: '巫师3：狂猎 — 重制版',
        nameEn: 'The Witcher 3: Wild Hunt — Remastered',
        nameKeys: ['巫师3狂猎重制版', 'thewitcher3wildhuntremastered'],
        developers: ['CD PROJEKT RED'],
        reviewCount: 850_000,
        firstSeenOn: '2015-05-18',
      },
      {
        appId: 5000001,
        name: 'The Witcher 3: Wild Hunt Fan Tribute',
        nameKeys: ['thewitcher3wildhuntfantribute'],
        developers: ['Fan'],
        reviewCount: 3,
        firstSeenOn: '2026-11-01',
      },
    ]);
    const itemId = await addItem('m1', '《巫师3：狂猎》十周年更新上线');
    const [game] = await linkGameMentions(handle.db, itemId, [
      mention('The Witcher 3: Wild Hunt', '巫师3：狂猎'),
    ]);
    const row = await gameRow('The Witcher 3: Wild Hunt');
    expect(await findSteamMatch(deps, { ...row, id: game! })).toMatchObject({
      appId: 292030,
      via: 'partial',
    });
    expect(searchedTerms).toEqual(['The Witcher 3: Wild Hunt', '巫师3：狂猎']);
    expect(llm.matchGameEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        candidates: [
          expect.objectContaining({ developers: ['CD PROJEKT RED'] }),
          expect.objectContaining({ developers: ['Fan'] }),
        ],
      }),
    );
  });

  it('新建游戏时别名不放和原名相同的写法', async () => {
    await linkGameMentions(handle.db, await addItem('m1'), [mention('PEAK', 'Peak')]);
    expect((await gameRow('PEAK')).aliases).toEqual([]);
  });
});

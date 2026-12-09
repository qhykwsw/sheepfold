import {
  createDb,
  getSteamAppDetail,
  listSteamTags,
  requireEnv,
  schema,
  searchSteamApps,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { asc, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshSteamCatalog } from '../src/steam-catalog';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });

interface FakeGame {
  appid: number;
  name: string;
  reviews?: number;
  positive?: number;
  price?: number;
  discount?: number;
  comingSoon?: boolean;
  display?: string;
  releaseAt?: number;
  earlyAccess?: boolean;
}

const storeItem = (game: FakeGame) => ({
  item_type: 0,
  id: game.appid,
  success: 1,
  visible: true,
  appid: game.appid,
  name: game.name,
  type: 0,
  ...(game.earlyAccess ? { is_early_access: true } : {}),
  ...(game.comingSoon ? { is_coming_soon: true } : {}),
  tagids: [19, 492],
  reviews: {
    summary_filtered: { review_count: game.reviews ?? 0, percent_positive: game.positive ?? 0 },
  },
  basic_info: { developers: [{ name: 'Dev' }], publishers: [{ name: 'Pub' }] },
  release: game.comingSoon
    ? {
        is_coming_soon: true,
        coming_soon_display: game.display ?? 'text_comingsoon',
        ...(game.releaseAt
          ? { steam_release_date: game.releaseAt }
          : { custom_release_date_message: '即将推出' }),
      }
    : { steam_release_date: game.releaseAt ?? 1_600_000_000 },
  platforms: { windows: true, steam_deck_compat_category: 3 },
  ...(game.price === undefined
    ? {}
    : {
        best_purchase_option: {
          final_price_in_cents: String(game.price),
          ...(game.discount ? { discount_pct: game.discount } : {}),
        },
      }),
});

function fakeSteam(world: {
  cn: FakeGame[];
  us: FakeGame[];
  demos?: { appid: number; parent: number }[];
  englishNames?: Record<number, string>;
}) {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.includes('GetTagList')) {
      return json({
        response: {
          tags: [
            { tagid: 19, name: '动作' },
            { tagid: 492, name: '独立' },
          ],
        },
      });
    }
    const body = JSON.parse(url.searchParams.get('input_json') ?? '{}');
    if (url.pathname.includes('GetItems')) {
      return json({
        response: {
          store_items: body.ids.map(({ appid }: { appid: number }) => ({
            appid,
            name: world.englishNames?.[appid],
          })),
        },
      });
    }
    const { start, count, filters } = body.query;
    const list = filters.type_filters.include_demos
      ? (world.demos ?? []).map((demo) => ({
          appid: demo.appid,
          name: `Demo ${demo.appid}`,
          type: 1,
          related_items: { parent_appid: demo.parent },
        }))
      : (body.context.country_code === 'CN' ? world.cn : world.us).map(storeItem);
    const sorted = [...list].sort((a, b) => a.appid - b.appid);
    return json({
      response: {
        metadata: { total_matching_records: sorted.length, start, count },
        store_items: sorted.slice(start, start + count),
      },
    });
  });
}

async function run(world: Parameters<typeof fakeSteam>[0], at: string) {
  return refreshSteamCatalog({
    db: handle.db,
    logger,
    ctx: {
      rsshubBaseUrl: 'http://rsshub.test',
      fetch: fakeSteam(world) as unknown as typeof fetch,
    },
    now: () => new Date(at),
    fetchOptions: { minIntervalMs: 0, retryDelaysMs: [], pageSize: 3, pageOverlap: 1 },
  });
}

const apps = () => handle.db.select().from(schema.steamApps).orderBy(asc(schema.steamApps.appId));
const history = () =>
  handle.db
    .select()
    .from(schema.steamAppHistory)
    .orderBy(asc(schema.steamAppHistory.appId), asc(schema.steamAppHistory.day));
const events = () =>
  handle.db
    .select({
      appId: schema.steamAppEvents.appId,
      day: schema.steamAppEvents.day,
      kind: schema.steamAppEvents.kind,
      detail: schema.steamAppEvents.detail,
    })
    .from(schema.steamAppEvents)
    .orderBy(asc(schema.steamAppEvents.appId), asc(schema.steamAppEvents.kind));
const versions = async () =>
  Object.fromEntries(
    (
      await handle.db.execute<{ app_id: number; xmin: string }>(
        sql`select app_id, xmin::text from steam_apps`,
      )
    ).rows.map((row) => [row.app_id, row.xmin]),
  );

const DEC_8 = Date.UTC(2026, 11, 8, 18) / 1000;

const day1 = {
  cn: [
    { appid: 10, name: '中文名', reviews: 500, positive: 96, price: 3_500 },
    { appid: 20, name: 'Early Bird', reviews: 50, positive: 80, price: 2_000, earlyAccess: true },
    { appid: 30, name: 'Soon', comingSoon: true },
    {
      appid: 40,
      name: 'Quarter',
      comingSoon: true,
      display: 'date_quarter',
      releaseAt: 1_806_476_400,
    },
    { appid: 60, name: 'Only CN', reviews: 3, positive: 100, price: 1_800 },
  ],
  us: [
    { appid: 10, name: 'English Name', reviews: 500, positive: 96, price: 999 },
    { appid: 20, name: 'Early Bird', reviews: 50, positive: 80, price: 499, earlyAccess: true },
    { appid: 30, name: 'Soon', comingSoon: true },
    {
      appid: 40,
      name: 'Quarter',
      comingSoon: true,
      display: 'date_quarter',
      releaseAt: 1_806_476_400,
    },
    { appid: 50, name: 'Only US', reviews: 12, positive: 50, price: 1_499, discount: 50 },
  ],
  demos: [
    { appid: 11, parent: 10 },
    { appid: 12, parent: 999 },
  ],
  englishNames: { 60: 'Only CN English' },
} satisfies Parameters<typeof fakeSteam>[0];

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.steamApps}, ${schema.steamAppHistory}, ${schema.steamAppEvents}`,
  );
});

describe('Steam 游戏库', () => {
  it('第一次全量：国区为准、美区补英文名和美元价，Demo 归到本体，每款记一行基线，不记上架', async () => {
    const summary = await run(day1, '2026-11-28T02:30:00+08:00');
    expect(summary).toMatchObject({ games: 6, added: 6, updated: 0, removed: 0, events: 0 });

    const rows = await apps();
    expect(rows.map((row) => row.appId)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(rows[0]).toMatchObject({
      name: '中文名',
      nameEn: 'English Name',
      nameKeys: ['中文名', 'englishname'],
      tags: ['动作', '独立'],
      platforms: ['windows', 'steamdeck'],
      priceCny: 3_500,
      priceUsd: 999,
      reviewPositive: 96,
      cnAvailable: true,
      demoAppIds: [11],
      firstSeenOn: '2026-11-28',
      removedOn: null,
    });
    expect(rows[2]).toMatchObject({ comingSoon: true, releasedOn: null, releaseText: '即将推出' });
    expect(rows[3]).toMatchObject({ releasedOn: null, releaseText: '2027 年第一季度' });
    expect(rows[4]).toMatchObject({
      name: 'Only US',
      nameEn: 'Only US',
      priceCny: null,
      priceUsd: 1_499,
      discountPct: 50,
      cnAvailable: false,
    });
    expect(rows[5]).toMatchObject({
      nameEn: 'Only CN English',
      priceUsd: null,
      reviewPositive: null,
    });

    expect((await history()).map((row) => [row.appId, row.day, row.reviewCount])).toEqual([
      [10, '2026-11-28', 500],
      [20, '2026-11-28', 50],
      [30, '2026-11-28', 0],
      [40, '2026-11-28', 0],
      [50, '2026-11-28', 12],
      [60, '2026-11-28', 3],
    ]);
    expect(await events()).toEqual([]);
  });

  it('再抓一遍没有变化：一行都不写', async () => {
    await run(day1, '2026-11-28T02:30:00+08:00');
    const before = await versions();
    const summary = await run(day1, '2026-11-29T02:30:00+08:00');
    expect(summary).toMatchObject({ added: 0, updated: 0, removed: 0, historyRows: 0, events: 0 });
    expect(await versions()).toEqual(before);
    expect(await history()).toHaveLength(6);
  });

  it('有变化时只写变了的行，评测数和价格记历史，发售、改期、转正、上架、下架记事件', async () => {
    await run(day1, '2026-11-28T02:30:00+08:00');
    const before = await versions();
    const [a, b, , , f] = day1.cn;
    const day2 = {
      ...day1,
      cn: [
        a!,
        { ...b!, reviews: 80, earlyAccess: false, releaseAt: 1_795_000_000 },
        { appid: 30, name: 'Soon', reviews: 1, releaseAt: 1_795_100_000 },
        { appid: 40, name: 'Quarter', comingSoon: true, display: 'date_full', releaseAt: DEC_8 },
        f!,
        { appid: 70, name: 'New Game', comingSoon: true },
      ],
      us: day1.us.filter((game) => game.appid !== 50),
    };
    const summary = await run(day2, '2026-11-29T02:30:00+08:00');
    expect(summary).toMatchObject({ added: 1, updated: 3, removed: 1 });

    const after = await versions();
    expect(after[10]).toBe(before[10]);
    expect(after[60]).toBe(before[60]);
    expect(after[20]).not.toBe(before[20]);

    expect(await events()).toEqual([
      { appId: 20, day: '2026-11-29', kind: 'early_access_ended', detail: '2026-11-18' },
      { appId: 30, day: '2026-11-29', kind: 'released', detail: '2026-11-19' },
      {
        appId: 40,
        day: '2026-11-29',
        kind: 'release_changed',
        detail: '2027 年第一季度 → 2026-12-08',
      },
      { appId: 50, day: '2026-11-29', kind: 'removed', detail: null },
      { appId: 70, day: '2026-11-29', kind: 'added', detail: null },
    ]);
    expect(
      (await history()).filter((row) => row.day === '2026-11-29').map((row) => row.appId),
    ).toEqual([20, 30, 70]);
    const removed = (await apps()).find((row) => row.appId === 50);
    expect(removed?.removedOn).toBe('2026-11-29');

    await run(day1, '2026-11-30T02:30:00+08:00');
    expect((await apps()).find((row) => row.appId === 50)?.removedOn).toBeNull();
    expect((await events()).filter((event) => event.day === '2026-11-30')).toContainEqual({
      appId: 50,
      day: '2026-11-30',
      kind: 'added',
      detail: '重新上架',
    });
  });

  it('抓到的比库里在架的少了一成以上时不标下架', async () => {
    await run(day1, '2026-11-28T02:30:00+08:00');
    const summary = await run(
      { cn: day1.cn.slice(0, 2), us: day1.us.slice(0, 2) },
      '2026-11-29T02:30:00+08:00',
    );
    expect(summary).toMatchObject({ removed: 0, removalSkipped: true });
    expect((await apps()).every((row) => row.removedOn === null)).toBe(true);
    expect(await events()).toEqual([]);
  });

  it('MCP 用的查询：按名字、标签、发售时间搜，Demo 的 appid 查到本体，标签计数', async () => {
    await run(day1, '2026-11-28T02:30:00+08:00');
    const { db } = handle;
    const ids = async (search: Parameters<typeof searchSteamApps>[1]) =>
      (await searchSteamApps(db, search)).map((row) => row.appId);

    expect(await ids({ query: '中文', limit: 10 })).toEqual([10]);
    expect(await ids({ query: 'english NAME', limit: 10 })).toEqual([10]);
    expect(await ids({ query: 'only', limit: 10 })).toEqual([50, 60]);
    expect(await ids({ tags: ['独立', '动作'], comingSoon: true, limit: 10 })).toEqual([30, 40]);
    expect(
      await ids({ developer: 'DEV', releasedFrom: '2020-09-13', minReviews: 10, limit: 10 }),
    ).toEqual([10, 20, 50]);
    expect(await ids({ sort: 'rating', limit: 3 })).toEqual([10, 20, 50]);

    const detail = await getSteamAppDetail(db, 11, '2026-01-01');
    expect(detail).toMatchObject({ app: { appId: 10 }, viaDemo: true, events: [] });
    expect(detail?.history).toEqual([
      { day: '2026-11-28', reviewCount: 500, reviewPositive: 96, priceCny: 3_500, discountPct: 0 },
    ]);
    expect(await getSteamAppDetail(db, 404, '2026-01-01')).toBeNull();

    expect((await listSteamTags(db)).toSorted((a, b) => a.tag.localeCompare(b.tag))).toEqual(
      [
        { tag: '动作', games: 6 },
        { tag: '独立', games: 6 },
      ].toSorted((a, b) => a.tag.localeCompare(b.tag)),
    );
  });
});

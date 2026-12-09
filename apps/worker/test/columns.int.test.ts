import {
  createDb,
  getArenaLeaderboard,
  getEarningsReport,
  getLlmBenchmarks,
  listEarningsCalendar,
  listEarningsDocumentUrls,
  listEarningsReports,
  listGiveaways,
  requireEnv,
  saveArenaLeaderboard,
  saveCalendarEntries,
  saveEarningsReport,
  saveGiveaways,
  saveLlmBenchmarks,
  schema,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type {
  ArenaEntry,
  CalendarEntry,
  EarningsFacts,
  Giveaway,
  LlmBenchmark,
} from '@sheepfold/domain';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.modelRankings}, ${schema.llmBenchmarks}, ${schema.giveaways}, ${schema.calendarEntries}, ${schema.earningsReports} restart identity`,
  );
});

describe('模型排行', () => {
  const entry = (publishDate: string, rank: number, modelName: string): ArenaEntry => ({
    source: 'lmarena',
    arena: 'text',
    publishDate,
    rank,
    modelName,
    organization: null,
    license: null,
    rating: 1500 - rank,
    ratingLower: null,
    ratingUpper: null,
    votes: 100,
  });

  it('同一期只存一次，名次变化对比上一期，新上榜为 null', async () => {
    await saveArenaLeaderboard(handle.db, [
      entry('2026-10-01', 1, 'A'),
      entry('2026-10-01', 2, 'B'),
    ]);
    expect(await saveArenaLeaderboard(handle.db, [entry('2026-10-01', 1, 'A')])).toBe(0);
    await saveArenaLeaderboard(handle.db, [
      entry('2026-10-15', 1, 'B'),
      entry('2026-10-15', 2, 'A'),
      entry('2026-10-15', 3, 'C'),
    ]);
    const board = await getArenaLeaderboard(handle.db, 'lmarena', 'text', 10);
    expect(board?.publishDate).toBe('2026-10-15');
    expect(board?.rows.map((r) => [r.modelName, r.previousRank])).toEqual([
      ['B', 2],
      ['A', 1],
      ['C', null],
    ]);
  });
});

describe('Artificial Analysis', () => {
  const benchmark = (
    day: string,
    modelId: string,
    intelligenceIndex: number | null,
  ): LlmBenchmark => ({
    day,
    modelId,
    name: modelId,
    creator: 'Lab',
    intelligenceIndex,
    codingIndex: null,
    mathIndex: null,
    priceBlended: null,
    priceInput: null,
    priceOutput: null,
    outputSpeed: null,
    timeToFirstToken: null,
  });

  it('同一天重复保存覆盖为最新值，读取最新一天并按智能指数排序', async () => {
    await saveLlmBenchmarks(handle.db, [benchmark('2026-10-25', 'old', 90)]);
    await saveLlmBenchmarks(handle.db, [
      benchmark('2026-10-26', 'a', 60),
      benchmark('2026-10-26', 'b', null),
    ]);
    await saveLlmBenchmarks(handle.db, [
      benchmark('2026-10-26', 'a', 65),
      benchmark('2026-10-26', 'c', 70),
    ]);
    const latest = await getLlmBenchmarks(handle.db, 10);
    expect(latest?.day).toBe('2026-10-26');
    expect(latest?.rows.map((r) => [r.modelId, r.intelligenceIndex])).toEqual([
      ['c', 70],
      ['a', 65],
      ['b', null],
    ]);
  });

  it('媒体榜单与 LMArena 的同名榜单互不影响', async () => {
    const media = (source: ArenaEntry['source'], modelName: string): ArenaEntry => ({
      source,
      arena: 'text_to_image',
      publishDate: '2026-10-26',
      rank: 1,
      modelName,
      organization: null,
      license: null,
      rating: 1200,
      ratingLower: null,
      ratingUpper: null,
      votes: null,
    });
    await saveArenaLeaderboard(handle.db, [
      media('lmarena', 'L'),
      media('artificial_analysis', 'A'),
    ]);
    const aa = await getArenaLeaderboard(handle.db, 'artificial_analysis', 'text_to_image', 10);
    expect(aa?.rows.map((r) => r.modelName)).toEqual(['A']);
  });
});

describe('喜加一', () => {
  const giveaway = (externalId: string, startsAt: string, endsAt: string): Giveaway => ({
    source: 'epic',
    externalId,
    title: externalId,
    platforms: 'Epic Games Store',
    worth: null,
    imageUrl: null,
    url: `https://store.test/${externalId}`,
    description: null,
    startsAt: new Date(startsAt),
    endsAt: new Date(endsAt),
  });
  const now = new Date('2026-10-26T00:00:00Z');

  it('区分进行中和即将开始；不再出现的标为结束', async () => {
    await saveGiveaways(
      handle.db,
      'epic',
      [
        giveaway('current', '2026-10-22T15:00:00Z', '2026-10-29T15:00:00Z'),
        giveaway('next', '2026-10-29T15:00:00Z', '2026-11-05T15:00:00Z'),
      ],
      now,
    );
    expect(await listGiveaways(handle.db, now)).toMatchObject({
      active: [{ title: 'current' }],
      upcoming: [{ title: 'next' }],
    });
    await saveGiveaways(
      handle.db,
      'epic',
      [giveaway('next', '2026-10-29T15:00:00Z', '2026-11-05T15:00:00Z')],
      now,
    );
    expect((await listGiveaways(handle.db, now)).active).toEqual([]);
  });
});

describe('财报日历', () => {
  const earnings = (externalId: string, date: string): CalendarEntry => ({
    kind: 'earnings',
    source: 'nasdaq',
    externalId,
    date,
    title: externalId,
    subject: 'X',
    url: null,
    detail: {},
  });

  it('推算日期被修正后，旧的未来日期删掉，过去的保留', async () => {
    const today = '2026-10-26';
    await saveCalendarEntries(
      handle.db,
      'earnings',
      'nasdaq',
      [earnings('past', '2026-10-20'), earnings('old-estimate', '2026-11-18')],
      today,
    );
    await saveCalendarEntries(
      handle.db,
      'earnings',
      'nasdaq',
      [earnings('new-estimate', '2026-11-19')],
      today,
    );
    const rows = await listEarningsCalendar(handle.db, '2026-10-01', '2026-12-31');
    expect(rows.map((r) => r.title)).toEqual(['past', 'new-estimate']);
  });
});

describe('财报', () => {
  beforeEach(async () => {
    await handle.db
      .insert(schema.entities)
      .values({
        slug: 'netease',
        domain: 'game',
        name: '网易',
        kind: 'organization',
        tier: 'A',
        accounts: { x: [] },
        position: 0,
      })
      .onConflictDoNothing();
  });

  const facts = (overrides: Partial<EarningsFacts> = {}): EarningsFacts => ({
    periodEnd: '2026-09-30',
    periodLabel: '2026 年第三季度',
    currency: 'CNY',
    revenue: { value: 28.4e9, previous: null, yoy: null },
    netIncome: null,
    segmentRevenue: null,
    summaryZh: '营收 284 亿元',
    keyPoints: ['游戏收入增长'],
    ...overrides,
  });
  const document = (market: 'us' | 'hk', url: string) => ({
    market,
    title: market === 'us' ? 'Form 6-K' : '業績公告',
    url,
    disclosedAt: '2026-11-19T10:00:00.000Z',
  });
  const base = { company: 'netease', companyName: '网易', disclosedOn: '2026-11-19' };

  it('两地上市的合成一份：数字更全的那份原文当正文，各份原文都留着', async () => {
    const hk = document('hk', 'https://hkex.test/a.pdf');
    const us = document('us', 'https://sec.test/a-index.htm');
    expect(await saveEarningsReport(handle.db, { ...base, facts: facts(), document: hk })).toBe(
      'added',
    );
    const fuller = facts({
      revenue: { value: 28.4e9, previous: 26.2e9, yoy: 8.4 },
      netIncome: { value: 8.6e9, previous: 6.5e9, yoy: 32.3 },
      summaryZh: '营收 284 亿元，净利润 86 亿元',
    });
    expect(
      await saveEarningsReport(handle.db, {
        ...base,
        facts: fuller,
        document: us,
        disclosedOn: '2026-11-20',
      }),
    ).toBe('merged');

    const [report, ...rest] = await listEarningsReports(handle.db, '2026-01-01', ['game']);
    expect(rest).toHaveLength(0);
    expect(report).toMatchObject({
      company: 'netease',
      periodEnd: '2026-09-30',
      disclosedOn: '2026-11-19',
      revenueYoy: 8.4,
      netIncome: 8.6e9,
      summaryZh: '营收 284 亿元，净利润 86 亿元',
    });
    expect(report?.documents.map((doc) => doc.url)).toEqual([us.url, hk.url]);
    expect(await listEarningsDocumentUrls(handle.db, 'netease')).toEqual(new Set([us.url, hk.url]));

    await saveEarningsReport(handle.db, {
      ...base,
      facts: facts({ summaryZh: '另一份' }),
      document: document('hk', 'https://hkex.test/b.pdf'),
    });
    const found = await getEarningsReport(handle.db, report!.id);
    expect(found?.report.summaryZh).toBe('营收 284 亿元，净利润 86 亿元');
    expect(found?.report.documents).toHaveLength(3);
    expect(found?.events).toEqual([]);
  });

  it('不同报告期各是一份，从新到旧排', async () => {
    const save = (periodEnd: string, disclosedOn: string) =>
      saveEarningsReport(handle.db, {
        ...base,
        disclosedOn,
        facts: facts({ periodEnd, periodLabel: periodEnd }),
        document: document('us', `https://sec.test/${periodEnd}`),
      });
    await save('2026-06-30', '2026-08-14');
    await save('2026-09-30', '2026-11-19');
    await save('2025-06-30', '2025-08-15');
    expect(
      (await listEarningsReports(handle.db, '2025-11-27', ['game'])).map(
        (report) => report.periodEnd,
      ),
    ).toEqual(['2026-09-30', '2026-06-30']);
  });
});

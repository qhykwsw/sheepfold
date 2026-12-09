import {
  createDb,
  getArenaLeaderboard,
  getCalendarEntry,
  getDailyBrief,
  getDemoSyncHealth,
  getDomainNames,
  getEventDetail,
  getGameDetail,
  getItemDetail,
  getLlmBenchmarks,
  getTopic,
  getTopicSeries,
  latestTrendTitles,
  listActiveTopics,
  listDomains,
  listEarningsCalendar,
  listEventTopics,
  listFeedItems,
  listGiveaways,
  listHotEvents,
  listIndieGames,
  listLicenseBatches,
  listTopicEvents,
  listTrendAnalyses,
  mergeEvents,
  requireEnv,
  schema,
  searchEvents,
  searchItems,
  syncDomains,
  syncSeedSources,
  type Database,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { eq, getTableColumns, getTableName, inArray, is, Table } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  readDemoConfig,
  runDemoSync,
  LOCAL_ONLY_TABLES,
  SYNC_TABLES,
  syncDemo,
  type DemoSyncOptions,
} from '../src/demo';

const ROLES = ['source', 'demo', 'blank'];
const adminUrl = requireEnv('TEST_DATABASE_URL');
const suffix = randomBytes(4).toString('hex');
const databaseName = (role: string) =>
  `${new URL(adminUrl).pathname.slice(1)}_demo_${role}_${suffix}`;
const databaseUrl = (role: string) => {
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName(role)}`;
  return url.toString();
};

let admin: DbHandle;
let source: DbHandle;
let demo: DbHandle;
const logger = pino({ level: 'silent' });
// 避开整点：UTC 0 点和 16 点整会被当成只有日期的时间
const now = new Date('2026-11-20T02:30:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

const sync = (options: Partial<DemoSyncOptions> = {}) =>
  syncDemo(source.pool, demo.pool, { retentionDays: 60, fullText: true, now, ...options });

async function dump(handle: DbHandle): Promise<Record<string, unknown[]>> {
  const tables: Record<string, unknown[]> = {};
  for (const table of SYNC_TABLES) {
    const keys = table.key.map((key) => `t.${key.name}`).join(', ');
    const result = await handle.pool.query<{ row: unknown }>(
      `select to_jsonb(t) - $1::text[] as row from ${table.name} t order by ${keys}`,
      [table.excluded],
    );
    tables[table.name] = result.rows.map(({ row }) => row);
  }
  return tables;
}

const scalar = async <T>(handle: DbHandle, text: string): Promise<T> =>
  ((await handle.pool.query<{ value: T }>(text)).rows[0] as { value: T }).value;
const ids = async (handle: DbHandle, table: string): Promise<number[]> =>
  (await handle.pool.query<{ id: number }>(`select id from ${table} order by id`)).rows.map(
    (row) => row.id,
  );

const seeded = {} as {
  lab: number;
  news: number;
  launch: number;
  rumor: number;
  older: number;
  items: Record<
    'official' | 'followUp' | 'rumor' | 'game' | 'older' | 'offTopic' | 'pending',
    number
  >;
  topic: number;
  mergedTopic: number;
  game: number;
  license: number;
};

const vector = (first: number) => Array.from({ length: 1024 }, (_, i) => (i === 0 ? first : 0));

let itemCount = 0;
async function addItem(
  sourceId: number,
  fields: Partial<typeof schema.items.$inferInsert> & { title: string; at: Date },
): Promise<number> {
  itemCount += 1;
  const { at, ...rest } = fields;
  const [row] = await source.db
    .insert(schema.items)
    .values({
      sourceId,
      externalId: `item-${itemCount}`,
      url: `https://example.test/${itemCount}`,
      summary: '信源自带的摘要',
      content: '<p>信源原始内容</p>',
      raw: { feed: 'raw' },
      author: '作者',
      publishedAt: at,
      discoveredAt: new Date(at.getTime() + 10 * 60_000),
      reportAt: at,
      stage: 'done',
      processedAt: at,
      clusteredAt: at,
      body: `${fields.title} 的正文`,
      bodySource: 'extracted',
      bodyZh: `${fields.title} 的译文`,
      language: 'en',
      titleZh: `${fields.title}（中文）`,
      summaryZh: `${fields.title} 的摘要`,
      keyPoints: ['要点一', '要点二'],
      itemDomains: ['ai'],
      importance: 80,
      importanceReason: '重要',
      embedding: vector(1),
      tags: ['cs.AI'],
      ...rest,
    })
    .returning({ id: schema.items.id });
  return row!.id;
}

async function addEvent(titleZh: string, lastItemAt: Date, sourceCount = 1): Promise<number> {
  const [row] = await source.db
    .insert(schema.events)
    .values({
      titleZh,
      summaryZh: `${titleZh} 的摘要`,
      domains: ['ai'],
      importance: 80,
      bestTier: 'S',
      firstReportedAt: lastItemAt,
      itemCount: sourceCount,
      sourceCount,
      lastItemAt,
      buzz: 5,
    })
    .returning({ id: schema.events.id });
  return row!.id;
}

async function seed(): Promise<void> {
  const db = source.db;
  await syncDomains(db, [
    {
      slug: 'ai',
      name: 'AI',
      description: 'AI',
      importanceCriteria: '-',
      briefLimit: 5,
      position: 0,
    },
    {
      slug: 'game',
      name: '游戏',
      description: '游戏',
      importanceCriteria: '-',
      briefLimit: 4,
      position: 1,
    },
  ]);
  await syncSeedSources(
    db,
    (['lab', 'news'] as const).map((slug) => ({
      slug,
      name: slug,
      type: slug === 'lab' ? ('official' as const) : ('media' as const),
      domains: ['ai' as const],
      tier: 'S' as const,
      language: 'en',
      intervalMinutes: 60,
      enabled: true,
      notes: '内部备注',
      config: { kind: 'rss' as const, url: `https://${slug}.test/rss` },
    })),
  );
  const sources = await db
    .select({ id: schema.sources.id, slug: schema.sources.slug })
    .from(schema.sources);
  seeded.lab = sources.find((row) => row.slug === 'lab')!.id;
  seeded.news = sources.find((row) => row.slug === 'news')!.id;
  const [fetchRun] = await db
    .insert(schema.fetchRuns)
    .values({ sourceId: seeded.lab, trigger: 'schedule', status: 'succeeded' })
    .returning({ id: schema.fetchRuns.id });
  const [agentRun] = await db
    .insert(schema.agentRuns)
    .values({ kind: 'write_trend', executor: 'codex', model: 'test' })
    .returning({ id: schema.agentRuns.id });

  seeded.launch = await addEvent('GPT-6 发布', daysAgo(1), 2);
  seeded.rumor = await addEvent('传 GPT-6 将发布', daysAgo(2));
  seeded.older = await addEvent('四十天前的事', daysAgo(40));
  seeded.items = {
    official: await addItem(seeded.lab, {
      title: 'GPT-6 is here',
      at: daysAgo(1),
      eventId: seeded.launch,
      isOfficial: true,
      fetchRunId: fetchRun!.id,
      canonicalKey: 'test:gpt-6',
    }),
    followUp: await addItem(seeded.news, {
      title: 'GPT-6 first look',
      at: hoursAgo(20),
      eventId: seeded.launch,
    }),
    rumor: await addItem(seeded.news, {
      title: 'GPT-6 rumor',
      at: daysAgo(2),
      eventId: seeded.rumor,
    }),
    game: await addItem(seeded.news, {
      title: 'Indie hit',
      at: daysAgo(3),
      itemDomains: ['game'],
    }),
    older: await addItem(seeded.lab, {
      title: 'Forty days ago',
      at: daysAgo(40),
      eventId: seeded.older,
    }),
    offTopic: await addItem(seeded.news, { title: 'Off topic', at: daysAgo(1), itemDomains: [] }),
    pending: await addItem(seeded.news, { title: 'Pending', at: daysAgo(1), stage: 'enrich' }),
  };
  await db
    .update(schema.events)
    .set({
      firstReportItemId: seeded.items.official,
      officialItemId: seeded.items.official,
      officialAt: daysAgo(1),
    })
    .where(eq(schema.events.id, seeded.launch));
  await db
    .update(schema.events)
    .set({ firstReportItemId: seeded.items.rumor })
    .where(eq(schema.events.id, seeded.rumor));
  await db
    .update(schema.events)
    .set({ firstReportItemId: seeded.items.older })
    .where(eq(schema.events.id, seeded.older));
  await db.insert(schema.llmCalls).values({
    purpose: 'enrich',
    model: 'test',
    itemId: seeded.items.official,
    status: 'succeeded',
    durationMs: 1,
  });

  await db.insert(schema.dailyBriefs).values({
    day: '2026-11-19',
    coversUntil: new Date('2026-11-19T16:00:00Z'),
    intro: '今天的看点',
    entries: [
      { eventId: seeded.launch, comment: '点评一', domain: 'ai' },
      { eventId: seeded.rumor, comment: '点评二', domain: 'ai' },
    ],
    model: 'test',
  });

  const [topic] = await db
    .insert(schema.topics)
    .values({
      name: 'GPT-6',
      description: 'GPT-6 的发布与影响',
      domains: ['ai'],
      embedding: vector(1),
      embeddedAt: now,
    })
    .returning({ id: schema.topics.id });
  seeded.topic = topic!.id;
  const [mergedTopic] = await db
    .insert(schema.topics)
    .values({
      name: 'GPT 6',
      description: '重复的话题',
      domains: ['ai'],
      status: 'merged',
      mergedIntoId: seeded.topic,
    })
    .returning({ id: schema.topics.id });
  seeded.mergedTopic = mergedTopic!.id;
  await db.insert(schema.eventTopics).values(
    [seeded.launch, seeded.rumor, seeded.older].map((eventId) => ({
      eventId,
      topicId: seeded.topic,
      assignedBy: 'pipeline',
    })),
  );
  await db.insert(schema.trendAnalyses).values({
    topicId: seeded.topic,
    weekStart: '2026-11-09',
    title: 'GPT-6 这一周',
    content: '趋势解读正文',
    agentRunId: agentRun!.id,
  });

  const ranking = (publishDate: string, rank: number, modelName: string, arena = 'text') => ({
    source: 'lmarena',
    arena,
    publishDate,
    rank,
    modelName,
    organization: 'OpenAI',
    rating: 1500 - rank,
  });
  await db
    .insert(schema.modelRankings)
    .values([
      ranking('2026-08-01', 1, 'gpt-5'),
      ranking('2026-11-10', 1, 'gpt-5'),
      ranking('2026-11-10', 2, 'claude'),
      ranking('2026-11-17', 1, 'gpt-6'),
      ranking('2026-11-17', 2, 'gpt-5'),
      ranking('2026-07-01', 1, 'sonar', 'search'),
      ranking('2026-08-01', 1, 'sonar', 'search'),
    ]);
  const benchmark = (day: string, modelId: string) => ({
    day,
    modelId,
    name: modelId,
    creator: 'OpenAI',
    intelligenceIndex: 60,
  });
  await db
    .insert(schema.llmBenchmarks)
    .values([benchmark('2026-08-01', 'gpt-5'), benchmark('2026-11-19', 'gpt-6')]);
  await db.insert(schema.giveaways).values([
    {
      source: 'epic',
      externalId: 'free-now',
      title: '正在免费',
      platforms: 'Epic',
      url: 'https://example.test/free',
      startsAt: daysAgo(1),
      endsAt: daysAgo(-6),
    },
    {
      source: 'epic',
      externalId: 'ended',
      title: '已结束',
      platforms: 'Epic',
      url: 'https://example.test/ended',
      endedAt: daysAgo(3),
    },
  ]);
  const [license] = await db
    .insert(schema.calendarEntries)
    .values([
      {
        kind: 'license_batch',
        source: 'nppa',
        externalId: '2026-11',
        date: '2026-11-15',
        title: '11 月国产网络游戏审批信息',
        subject: '国产',
        url: 'https://example.test/nppa',
        detail: { count: 2, games: ['甲', '乙'] },
      },
      {
        kind: 'earnings',
        source: 'sec',
        externalId: 'nvda-q3',
        date: '2026-11-25',
        title: 'NVIDIA Q3',
        subject: 'NVIDIA',
        detail: {},
      },
    ])
    .returning({ id: schema.calendarEntries.id });
  seeded.license = license!.id;

  const [game] = await db
    .insert(schema.games)
    .values({
      steamAppId: 1234,
      name: 'Indie Hit',
      nameZh: '独立爆款',
      nameKeys: ['indiehit'],
      developers: ['Solo Dev'],
      status: 'released',
      kind: 'indie',
      listed: true,
      buzz: 3,
      signals: [{ signal: 'players', value: 5000, multiple: 2.5, qualified: true }],
      blurb: '上榜原因',
      firstListedAt: daysAgo(2),
      lastListedAt: now,
      steamCheckedAt: now,
      lastSeenOnSteamAt: now,
    })
    .returning({ id: schema.games.id });
  seeded.game = game!.id;
  await db.insert(schema.gameSamples).values([
    { gameId: seeded.game, metric: 'players', sampledAt: hoursAgo(1), value: 5000 },
    { gameId: seeded.game, metric: 'players', sampledAt: hoursAgo(2), value: 4000 },
    { gameId: seeded.game, metric: 'followers', sampledAt: daysAgo(1), value: 900 },
    { gameId: seeded.game, metric: 'players', sampledAt: daysAgo(90), value: 10 },
  ]);
  await db.insert(schema.gameMentions).values({ gameId: seeded.game, itemId: seeded.items.game });
}

async function frontend(db: Database) {
  const { offTopic: _offTopic, pending: _pending, ...pushed } = seeded.items;
  const itemIds = Object.values(pushed);
  const eventIds = [seeded.launch, seeded.rumor, seeded.older];
  const game = await getGameDetail(db, seeded.game, now);
  return {
    domains: await listDomains(db),
    domainNames: await getDomainNames(db),
    feed: await listFeedItems(db, { limit: 50 }),
    items: await Promise.all(itemIds.map((id) => getItemDetail(db, id))),
    searchItems: await searchItems(db, 'GPT-6', 20),
    searchEvents: await searchEvents(db, 'GPT-6', 20),
    hot: await listHotEvents(db, now, { limit: 20 }),
    events: await Promise.all(eventIds.map((id) => getEventDetail(db, id))),
    eventTopics: await Promise.all(eventIds.map((id) => listEventTopics(db, id))),
    brief: await getDailyBrief(db),
    topics: await listActiveTopics(db),
    mergedTopic: await getTopic(db, seeded.mergedTopic),
    series: [...(await getTopicSeries(db, [seeded.topic], '2026-11-07', '2026-11-20'))],
    topicEvents: await listTopicEvents(db, seeded.topic, daysAgo(90), 50),
    trends: (await listTrendAnalyses(db, seeded.topic, 5)).map((row) => ({
      ...row,
      agentRunId: null,
    })),
    trendTitles: [...(await latestTrendTitles(db, [seeded.topic]))],
    textBoard: await getArenaLeaderboard(db, 'lmarena', 'text', 50),
    searchBoard: await getArenaLeaderboard(db, 'lmarena', 'search', 50),
    benchmarks: await getLlmBenchmarks(db, 50),
    giveaways: await listGiveaways(db, now),
    earnings: await listEarningsCalendar(db, '2026-11-13', '2027-01-19'),
    licenses: await listLicenseBatches(db, 12),
    license: await getCalendarEntry(db, seeded.license),
    indie: await listIndieGames(db, now),
    game: game && {
      ...game,
      game: { ...game.game, nameKeys: [], steamCheckedAt: null, lastSeenOnSteamAt: null },
    },
  };
}

beforeAll(async () => {
  admin = createDb(adminUrl, { max: 1 });
  for (const role of ROLES) await admin.pool.query(`create database "${databaseName(role)}"`);
  for (const role of ['source', 'demo']) await runMigrations(databaseUrl(role));
  source = createDb(databaseUrl('source'));
  demo = createDb(databaseUrl('demo'));
  await seed();
}, 60_000);

afterAll(async () => {
  await source?.close();
  await demo?.close();
  // 连接池关闭后连接还要一会儿才真正断开，等它们断干净再删库
  const names = ROLES.map(databaseName);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const open = await admin.pool.query(
      `select 1 from pg_stat_activity where datname = any($1::text[])`,
      [names],
    );
    if (open.rowCount === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const name of names) await admin.pool.query(`drop database if exists "${name}"`);
  await admin.close();
});

describe('演示库同步', () => {
  it('第一次同步把展示用的行推过去，前台和接口两边读到的一样', async () => {
    const counts = await sync();
    expect(counts.items).toEqual({ written: 5, deleted: 0 });
    expect(counts.events).toEqual({ written: 3, deleted: 0 });
    expect(counts.sources).toEqual({ written: 2, deleted: 0 });

    expect(await ids(demo, 'items')).toEqual(
      [
        seeded.items.official,
        seeded.items.followUp,
        seeded.items.rumor,
        seeded.items.game,
        seeded.items.older,
      ].sort((a, b) => a - b),
    );
    expect(await frontend(demo.db)).toEqual(await frontend(source.db));
  });

  it('只留在运行机上的表是空的，条目的原始数据、向量、信源原始内容都是空值', async () => {
    for (const table of [
      'llm_calls',
      'agent_runs',
      'agent_actions',
      'fetch_runs',
      'source_configs',
    ]) {
      expect(await scalar(demo, `select count(*)::int as value from ${table}`), table).toBe(0);
    }
    for (const table of ['entities', 'platform_accounts', 'demo_sync_runs']) {
      expect(await scalar(demo, `select count(*)::int as value from ${table}`), table).toBe(0);
    }
    expect(
      await scalar(
        demo,
        `select count(*)::int as value from items
          where raw is not null or embedding is not null or content is not null
            or summary is not null or fetch_run_id is not null or canonical_key is not null
            or processed_at is not null or clustered_at is not null or queued_at is not null`,
      ),
    ).toBe(0);
    expect(
      await scalar(demo, `select count(*)::int as value from topics where embedding is not null`),
    ).toBe(0);
    expect(
      await scalar(
        demo,
        `select count(*)::int as value from sources
          where notes is not null or current_config_id is not null or next_fetch_at is not null`,
      ),
    ).toBe(0);
  });

  it('连跑两次，第二次不写任何行', async () => {
    const before = await dump(demo);
    expect(await sync()).toEqual({});
    expect(await dump(demo)).toEqual(before);
  });

  it('演示库里被手动删掉、改掉的行，下一次同步恢复原样', async () => {
    const before = await dump(demo);
    await demo.pool.query(`delete from items where id = any($1)`, [
      [seeded.items.official, seeded.items.game],
    ]);
    await demo.pool.query(`delete from game_samples where metric = 'followers'`);
    await demo.pool.query(`delete from event_topics where event_id = $1`, [seeded.rumor]);
    await demo.pool.query(`update events set title_zh = '被改过' where id = $1`, [seeded.rumor]);
    await demo.pool.query(`update topics set name = '被改过', merged_into_id = null`);
    await demo.pool.query(`update items set body = '被改过' where id = $1`, [
      seeded.items.followUp,
    ]);
    await demo.pool.query(
      `insert into giveaways (id, source, external_id, title, platforms, url)
        overriding system value
        values (999, 'epic', 'stray', '多出来的', 'Epic', 'https://example.test/stray')`,
    );

    const counts = await sync();
    expect(counts.items).toEqual({ written: 3, deleted: 0 });
    expect(counts.game_mentions).toEqual({ written: 1, deleted: 0 });
    expect(counts.giveaways).toEqual({ written: 0, deleted: 1 });
    expect(await dump(demo)).toEqual(before);
    expect(await sync()).toEqual({});
  });

  it('不经 ORM 的更新也会改更新时间，下一次同步带过去', async () => {
    await source.pool.query(`update items set title_zh = 'GPT-6 来了' where id = $1`, [
      seeded.items.official,
    ]);
    expect((await sync()).items).toEqual({ written: 1, deleted: 0 });
    expect(await getItemDetail(demo.db, seeded.items.official)).toMatchObject({
      titleZh: 'GPT-6 来了',
    });
  });

  it('讨论度重算不改更新时间，常规同步不带；顺带推讨论度时只改讨论度', async () => {
    await source.pool.query(
      `begin; select set_config('sheepfold.keep_updated_at', 'on', true);
        update events set buzz = buzz + 1; commit;`,
    );
    expect(await sync()).toEqual({});
    const kept = await scalar<number>(demo, 'select count(*)::int as value from events');
    expect((await sync({ buzz: true })).events).toEqual({ written: kept, deleted: 0 });
    const buzz = (handle: DbHandle) =>
      handle.pool
        .query<{ id: number; buzz: number }>('select id, buzz from events order by id')
        .then(({ rows }) => rows);
    const onSource = new Map((await buzz(source)).map((row) => [row.id, row.buzz]));
    expect((await buzz(demo)).filter((row) => row.buzz !== onSource.get(row.id))).toEqual([]);
    expect(await sync({ buzz: true })).toEqual({});
  });

  it('运行机上合并两个事件后，被并掉的事件从演示库消失，它的条目指到保留下来的事件', async () => {
    await mergeEvents(source.db, seeded.launch, seeded.rumor);
    const counts = await sync();
    expect(counts.events?.deleted).toBe(1);

    expect(await ids(demo, 'events')).toEqual([seeded.launch, seeded.older]);
    const [moved] = await demo.db
      .select({ eventId: schema.items.eventId })
      .from(schema.items)
      .where(eq(schema.items.id, seeded.items.rumor));
    expect(moved?.eventId).toBe(seeded.launch);
    const brief = await getDailyBrief(demo.db);
    expect(brief?.entries.map((entry) => entry.event.id)).toEqual([seeded.launch]);
    expect(await frontend(demo.db)).toEqual(await frontend(source.db));
    expect(await sync()).toEqual({});
  });

  it('出了保留期的条目和事件被删掉，留下的行引用到的行一起带上', async () => {
    const ancient = await addEvent('九十天前的事', daysAgo(90));
    const ancientItem = await addItem(seeded.lab, {
      title: 'Ninety days ago',
      at: daysAgo(90),
      eventId: ancient,
    });
    await source.db.insert(schema.dailyBriefs).values({
      day: '2026-08-22',
      coversUntil: new Date('2026-08-22T16:00:00Z'),
      intro: '很久以前',
      entries: [{ eventId: ancient, comment: '点评', domain: 'ai' }],
      model: 'test',
    });
    const cited = await addEvent('简报提到的旧事', daysAgo(70));
    const citedItem = await addItem(seeded.lab, {
      title: 'Seventy days ago',
      at: daysAgo(70),
      eventId: cited,
    });
    await source.db
      .update(schema.events)
      .set({ firstReportItemId: citedItem })
      .where(eq(schema.events.id, cited));
    await source.db.insert(schema.dailyBriefs).values({
      day: '2026-11-18',
      coversUntil: new Date('2026-11-18T16:00:00Z'),
      intro: '回顾',
      entries: [{ eventId: cited, comment: '点评', domain: 'ai' }],
      model: 'test',
    });

    await sync();
    expect(await ids(demo, 'events')).toEqual([seeded.launch, seeded.older, cited]);
    expect(await ids(demo, 'items')).not.toContain(ancientItem);
    expect(await ids(demo, 'items')).toContain(citedItem);
    expect(
      await scalar(demo, `select array_agg(day::text order by day) as value from daily_briefs`),
    ).toEqual(['2026-11-18', '2026-11-19']);
    expect(await scalar(demo, `select count(*)::int as value from game_samples`)).toBe(3);
    expect(
      await scalar(
        demo,
        `select array_agg(distinct arena || ' ' || publish_date order by arena || ' ' || publish_date) as value
          from model_rankings`,
      ),
    ).toEqual(['search 2026-07-01', 'search 2026-08-01', 'text 2026-11-10', 'text 2026-11-17']);
    expect(
      await scalar(demo, `select array_agg(day::text order by day) as value from llm_benchmarks`),
    ).toEqual(['2026-08-01', '2026-11-19']);

    const counts = await sync({ retentionDays: 30 });
    expect(counts.events?.deleted).toBe(1);
    expect(counts.items?.deleted).toBe(1);
    expect(counts.event_topics?.deleted).toBe(1);
    expect(await ids(demo, 'events')).toEqual([seeded.launch, cited]);
    expect(await ids(demo, 'items')).not.toContain(seeded.items.older);
    expect(await sync({ retentionDays: 30 })).toEqual({});

    expect((await sync()).events).toEqual({ written: 1, deleted: 0 });
    expect(await ids(demo, 'events')).toEqual([seeded.launch, seeded.older, cited]);
  });

  it('全文开关为 0 时演示库里没有正文，改回 1 后恢复', async () => {
    const withBody = `select count(*)::int as value from items where body is not null or body_zh is not null`;
    const before = await dump(demo);
    const pushed = (before.items as unknown[]).length;
    expect(await scalar(demo, withBody)).toBe(pushed);

    expect((await sync({ fullText: false })).items).toEqual({ written: pushed, deleted: 0 });
    expect(await scalar(demo, withBody)).toBe(0);
    expect(await getItemDetail(demo.db, seeded.items.official)).toMatchObject({
      body: null,
      bodyZh: null,
      titleZh: 'GPT-6 来了',
      keyPoints: ['要点一', '要点二'],
    });
    expect(await sync({ fullText: false })).toEqual({});

    const fresh = await addItem(seeded.news, { title: 'Fresh', at: hoursAgo(1) });
    expect((await sync({ fullText: false })).items).toEqual({ written: 1, deleted: 0 });
    expect(await scalar(demo, withBody)).toBe(0);

    expect((await sync()).items).toEqual({ written: pushed + 1, deleted: 0 });
    expect(await getItemDetail(demo.db, fresh)).toMatchObject({
      body: 'Fresh 的正文',
      bodyZh: 'Fresh 的译文',
    });
    const after = await dump(demo);
    expect((after.items as { id: number }[]).filter((row) => row.id !== fresh)).toEqual(
      before.items,
    );
    expect(await sync()).toEqual({});
  });

  it('改动很多时分批提交，结果和一次提交的一样', async () => {
    const before = await dump(demo);
    await demo.pool.query(
      `truncate ${SYNC_TABLES.map((table) => table.name).join(', ')} restart identity cascade`,
    );
    const counts = await sync({ atomicLimit: 0 });
    expect(counts.items?.written).toBe((before.items as unknown[]).length);
    expect(await dump(demo)).toEqual(before);
    expect(await sync({ atomicLimit: 0 })).toEqual({});
  });

  it('对面不是演示库就不同步，不动里面的数据', async () => {
    const before = await dump(source);
    await expect(
      syncDemo(source.pool, source.pool, { retentionDays: 60, fullText: true, now }),
    ).rejects.toThrow('就是运行机的库');
    await expect(
      syncDemo(demo.pool, source.pool, { retentionDays: 60, fullText: true, now }),
    ).rejects.toThrow('不是演示库');
    const blank = createDb(databaseUrl('blank'), { max: 1 });
    await expect(
      syncDemo(source.pool, blank.pool, { retentionDays: 60, fullText: true, now }),
    ).rejects.toThrow('表结构和运行机不一致');
    await blank.close();
    expect(await dump(source)).toEqual(before);
  });

  it('同步表都有更新时间和维护它的触发器', async () => {
    const result = await source.pool.query<{ table: string }>(
      `select c.relname as "table" from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where t.tgname = 'set_updated_at' and not t.tgisinternal`,
    );
    const withTrigger = new Set(result.rows.map((row) => row.table));
    expect(SYNC_TABLES.filter((table) => !withTrigger.has(table.name))).toEqual([]);
  });

  it('schema 里每张表都写明推不推；推的表每一列都写明推不推', () => {
    const tables = Object.values(schema).filter((value) => is(value, Table));
    const listed = new Set([...SYNC_TABLES.map((table) => table.name), ...LOCAL_ONLY_TABLES]);
    expect(tables.map((table) => getTableName(table)).filter((name) => !listed.has(name))).toEqual(
      [],
    );
    const unlisted = SYNC_TABLES.flatMap((sync) => {
      const table = tables.find((candidate) => getTableName(candidate) === sync.name)!;
      const written = new Set([
        ...sync.key.map((key) => key.name),
        ...sync.columns.map((column) => (typeof column === 'string' ? column : column.name)),
        ...(sync.late ?? []),
        ...sync.excluded,
        'updated_at',
      ]);
      return Object.values(getTableColumns(table))
        .map((column) => column.name)
        .filter((name) => !written.has(name))
        .map((name) => `${sync.name}.${name}`);
    });
    expect(unlisted).toEqual([]);
  });
});

describe('演示库同步的运行记录', () => {
  const deps = (demoDatabaseUrl: string, at: Date) => ({
    db: source.db,
    pool: source.pool,
    logger,
    demoDatabaseUrl,
    retentionDays: 60,
    fullText: true,
    now: () => at,
  });

  it('成功和失败都写运行记录；失败、太久没成功时后台要提醒', async () => {
    expect(await getDemoSyncHealth(source.db, now)).toEqual({ state: 'idle' });

    await source.pool.query(`update events set buzz = 6 where id = $1`, [seeded.launch]);
    expect(await runDemoSync(deps(databaseUrl('demo'), hoursAgo(5)), 'manual')).toEqual({
      events: { written: 1, deleted: 0 },
    });
    const [succeeded] = await source.db.select().from(schema.demoSyncRuns);
    expect(succeeded).toMatchObject({
      trigger: 'manual',
      status: 'succeeded',
      rowsWritten: 1,
      rowsDeleted: 0,
      tables: { events: { written: 1, deleted: 0 } },
      errorMessage: null,
    });
    expect(await getDemoSyncHealth(source.db, hoursAgo(4))).toEqual({ state: 'ok' });
    expect(await getDemoSyncHealth(source.db, now)).toEqual({
      state: 'stale',
      lastSucceededAt: hoursAgo(5),
    });

    const unreachable = new URL(databaseUrl('demo'));
    unreachable.port = '1';
    await expect(
      runDemoSync(deps(unreachable.toString(), hoursAgo(1)), 'schedule'),
    ).rejects.toThrow();
    const failed = await source.db
      .select()
      .from(schema.demoSyncRuns)
      .where(eq(schema.demoSyncRuns.status, 'failed'));
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ trigger: 'schedule', finishedAt: hoursAgo(1) });
    expect(failed[0]!.errorMessage).toBeTruthy();
    expect(await getDemoSyncHealth(source.db, now)).toEqual({
      state: 'failed',
      failedAt: hoursAgo(1),
      message: failed[0]!.errorMessage,
      lastSucceededAt: hoursAgo(5),
    });

    await runDemoSync(deps(databaseUrl('demo'), now), 'schedule');
    expect(await getDemoSyncHealth(source.db, now)).toEqual({ state: 'ok' });
    const runs = await source.db
      .select({ id: schema.demoSyncRuns.id })
      .from(schema.demoSyncRuns)
      .where(inArray(schema.demoSyncRuns.status, ['succeeded', 'failed']));
    expect(runs).toHaveLength(3);
    expect(await scalar(demo, `select count(*)::int as value from demo_sync_runs`)).toBe(0);
    expect(
      await scalar(
        source,
        `select count(*)::int as value from demo_sync_runs where status = 'running'`,
      ),
    ).toBe(0);
  });

  it('读配置：没配演示库的地址就是不同步', () => {
    expect(readDemoConfig({})).toBeNull();
    expect(readDemoConfig({ DEMO_DATABASE_URL: '', SHEEPFOLD_FULL_TEXT: '0' })).toBeNull();
    expect(readDemoConfig({ DEMO_DATABASE_URL: 'postgres://demo' })).toEqual({
      demoDatabaseUrl: 'postgres://demo',
      retentionDays: 60,
      fullText: true,
    });
    expect(
      readDemoConfig({
        DEMO_DATABASE_URL: 'postgres://demo',
        DEMO_RETENTION_DAYS: '30',
        SHEEPFOLD_FULL_TEXT: '0',
      }),
    ).toEqual({ demoDatabaseUrl: 'postgres://demo', retentionDays: 30, fullText: false });
    expect(() =>
      readDemoConfig({ DEMO_DATABASE_URL: 'postgres://demo', DEMO_RETENTION_DAYS: 'two months' }),
    ).toThrow('DEMO_RETENTION_DAYS');
  });
});

import {
  createDb,
  createTopic,
  getTopic,
  getTopicSeries,
  listActiveTopics,
  listTopicEvents,
  mergeTopics,
  requireEnv,
  schema,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runTopicPipeline, type TopicDeps } from '../src/topics';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const now = new Date('2026-10-26T04:30:00Z');

const vec = (a: number, b = 0) => Array.from({ length: 1024 }, (_, i) => [a, b][i] ?? 0);

async function addEvent(title: string, embedding: number[], at: Date, sourceSlug = 'news') {
  const [source] = await handle.db
    .select({ id: schema.sources.id })
    .from(schema.sources)
    .where(sql`${schema.sources.slug} = ${sourceSlug}`);
  const [event] = await handle.db
    .insert(schema.events)
    .values({
      titleZh: title,
      domains: ['ai'],
      importance: 70,
      bestTier: 'B',
      firstReportedAt: at,
      itemCount: 1,
      sourceCount: 1,
      lastItemAt: at,
      createdAt: new Date(now.getTime() - 3_600_000),
    })
    .returning({ id: schema.events.id });
  await handle.db.insert(schema.items).values({
    sourceId: source!.id,
    externalId: `${title}-${Math.random()}`,
    url: `https://example.com/${encodeURIComponent(title)}`,
    title,
    titleZh: title,
    stage: 'done',
    itemDomains: ['ai'],
    importance: 70,
    embedding,
    eventId: event!.id,
    reportAt: at,
    isOfficial: false,
    clusteredAt: at,
  });
  return event!.id;
}

function deps(overrides: Partial<TopicDeps['llm']> = {}): TopicDeps {
  return {
    db: handle.db,
    logger: pino({ level: 'silent' }),
    now: () => now,
    llm: {
      embed: vi.fn(async () => vec(1)),
      filterTopicEvents: vi.fn<TopicDeps['llm']['filterTopicEvents']>(async (_topic, events) =>
        events.map((_, index) => index),
      ),
      classifyEventTopics: vi.fn<TopicDeps['llm']['classifyEventTopics']>(
        async (_event, candidates) => candidates.map((_, index) => index),
      ),
      ...overrides,
    },
  };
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
    sql`truncate ${schema.trendAnalyses}, ${schema.eventTopics}, ${schema.topics}, ${schema.events}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(
    handle.db,
    (['news', 'hot'] as const).map((slug) => ({
      slug,
      name: slug,
      type: slug === 'hot' ? ('hotlist' as const) : ('media' as const),
      domains: ['ai' as const],
      tier: 'B' as const,
      language: 'zh',
      intervalMinutes: 60,
      enabled: true,
      config: { kind: 'rss' as const, url: `https://${slug}.test/rss` },
    })),
  );
});

describe('话题处理流程', () => {
  it('新话题向量化后回溯归类相似事件，新事件按候选话题归类', async () => {
    const related = await addEvent(
      'Sora 新版发布',
      vec(1, 0.2),
      new Date(now.getTime() - 5 * 86_400_000),
    );
    await addEvent('无关的财报', vec(0, 1), new Date(now.getTime() - 5 * 86_400_000));
    const topicId = await createTopic(handle.db, {
      name: 'AI 视频生成',
      description: '文生视频、图生视频模型与产品的发布和进展',
      domains: ['ai'],
    });
    const d = deps();
    const first = await runTopicPipeline(d);
    expect(first).toMatchObject({ embedded: 1, backfilled: 1, assigned: 1 });
    expect((await listTopicEvents(handle.db, topicId, new Date(0), 10)).map((e) => e.id)).toEqual([
      related,
    ]);

    const fresh = await addEvent(
      '可灵 4.0 上线',
      vec(1, 0.1),
      new Date(now.getTime() - 2 * 3_600_000),
    );
    await runTopicPipeline(d);
    const ids = (await listTopicEvents(handle.db, topicId, new Date(0), 10)).map((e) => e.id);
    expect(ids).toContain(fresh);
    expect(d.llm.classifyEventTopics).toHaveBeenCalled();
  });

  it('每天的讨论度按信源类型计权，同一事件同一信源一天只算一次', async () => {
    const day = new Date('2026-10-25T02:00:00Z');
    const eventId = await addEvent('事件', vec(1), day, 'news');
    const [hot] = await handle.db
      .select({ id: schema.sources.id })
      .from(schema.sources)
      .where(sql`${schema.sources.slug} = 'hot'`);
    await handle.db.insert(schema.items).values({
      sourceId: hot!.id,
      externalId: 'hot-1',
      url: 'https://hot.test/1',
      title: '热搜',
      stage: 'done',
      eventId,
      reportAt: day,
    });
    const topicId = await createTopic(handle.db, {
      name: '测试话题',
      description: '用来测试讨论度曲线的话题范围',
      domains: ['ai'],
    });
    await handle.db.insert(schema.eventTopics).values({ eventId, topicId, assignedBy: 'agent' });
    const series = await getTopicSeries(handle.db, [topicId], '2026-10-24', '2026-10-26');
    expect(series.get(topicId)).toEqual([
      { day: '2026-10-24', buzz: 0, events: 0 },
      { day: '2026-10-25', buzz: 3 + 5, events: 1 },
      { day: '2026-10-26', buzz: 0, events: 0 },
    ]);
  });

  it('话题列表按话题统计事件数和最近事件时间', async () => {
    const at = new Date('2026-10-25T02:00:00Z');
    const eventId = await addEvent('事件', vec(1), at);
    const first = await createTopic(handle.db, {
      name: '甲',
      description: '第一个话题的范围界定',
      domains: ['ai'],
    });
    const second = await createTopic(handle.db, {
      name: '乙',
      description: '第二个话题的范围界定',
      domains: ['ai'],
    });
    await handle.db
      .insert(schema.eventTopics)
      .values({ eventId, topicId: first, assignedBy: 'agent' });
    const rows = await listActiveTopics(handle.db);
    expect(rows.map((t) => [t.id, t.eventCount, t.lastEventAt])).toEqual([
      [first, 1, at],
      [second, 0, null],
    ]);
  });

  it('合并后旧话题指向保留的话题，事件归属一并转过去', async () => {
    const eventId = await addEvent('事件', vec(1), now);
    const keep = await createTopic(handle.db, {
      name: '保留',
      description: '保留的话题范围界定',
      domains: ['ai'],
    });
    const other = await createTopic(handle.db, {
      name: '并入',
      description: '并入的话题范围界定',
      domains: ['ai'],
    });
    await handle.db
      .insert(schema.eventTopics)
      .values({ eventId, topicId: other, assignedBy: 'agent' });
    await mergeTopics(handle.db, keep, other);
    expect((await getTopic(handle.db, other))?.id).toBe(keep);
    expect((await listTopicEvents(handle.db, keep, new Date(0), 10)).map((e) => e.id)).toEqual([
      eventId,
    ]);
  });
});

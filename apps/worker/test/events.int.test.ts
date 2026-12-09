import {
  createDb,
  getDailyBrief,
  getEventDetail,
  listHotEvents,
  refreshBuzz,
  requireEnv,
  schema,
  syncDomains,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { SourceSeed } from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clusterItem, generateDailyBrief, runClusterBatch, type EventDeps } from '../src/events';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });
// 避开整点：UTC 0 点和 16 点整会被当成只有日期的时间
const now = new Date('2026-10-26T02:30:00Z');
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

function seed(slug: string, type: SourceSeed['type'], tier: SourceSeed['tier']): SourceSeed {
  return {
    slug,
    name: slug,
    type,
    domains: ['ai'],
    tier,
    language: 'en',
    intervalMinutes: 60,
    enabled: true,
    config: { kind: 'rss', url: `https://${slug}.test/rss` },
  };
}

function vec(a: number, b = 0, c = 0): number[] {
  return Array.from({ length: 1024 }, (_, i) => [a, b, c][i] ?? 0);
}

let counter = 0;
async function addDoneItem(
  slug: string,
  fields: {
    titleZh: string;
    embedding: number[];
    publishedAt: Date;
    discoveredAt?: Date;
    importance?: number;
    domains?: ('ai' | 'game')[];
    url?: string;
  },
): Promise<number> {
  const [source] = await handle.db
    .select({ id: schema.sources.id })
    .from(schema.sources)
    .where(eq(schema.sources.slug, slug));
  counter += 1;
  const [row] = await handle.db
    .insert(schema.items)
    .values({
      sourceId: source!.id,
      externalId: `${slug}-${counter}`,
      url: fields.url ?? `https://${slug}.test/${counter}`,
      title: fields.titleZh,
      publishedAt: fields.publishedAt,
      discoveredAt: fields.discoveredAt ?? new Date(fields.publishedAt.getTime() + 10 * 60_000),
      stage: 'done',
      titleZh: fields.titleZh,
      summaryZh: `${fields.titleZh}的摘要`,
      itemDomains: fields.domains ?? ['ai'],
      importance: fields.importance ?? 80,
      embedding: fields.embedding,
    })
    .returning({ id: schema.items.id });
  return row!.id;
}

function deps(llm: Partial<EventDeps['llm']> = {}): EventDeps {
  return {
    db: handle.db,
    logger,
    now: () => now,
    officialXHandles: async () => new Set(['openai']),
    llm: {
      chatModel: 'test-model',
      judgeSameEvent: vi.fn<EventDeps['llm']['judgeSameEvent']>(async () => null),
      writeBrief: vi.fn<EventDeps['llm']['writeBrief']>(async (_day, _candidates, sections) => ({
        intro: '今天的看点',
        entries: sections.flatMap((section) =>
          section.candidates.map((index) => ({
            domain: section.slug,
            index,
            comment: `点评 ${index + 1}`,
          })),
        ),
      })),
      ...llm,
    },
  };
}

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
  await syncDomains(handle.db, [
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
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.dailyBriefs}, ${schema.events}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [
    seed('lab', 'official', 'S'),
    seed('news', 'media', 'B'),
    seed('x', 'social', 'A'),
    seed('hot', 'hotlist', 'B'),
  ]);
});

describe('事件聚合', () => {
  it('近似重复直接归并；首报取最早的条目，官方发布单独记录', async () => {
    const leak = await addDoneItem('news', {
      titleZh: '传 OpenAI 将发布 GPT-6',
      embedding: vec(1, 0.1),
      publishedAt: hoursAgo(10),
      importance: 70,
    });
    const official = await addDoneItem('x', {
      titleZh: 'OpenAI 发布 GPT-6',
      embedding: vec(1, 0.12),
      publishedAt: hoursAgo(6),
      importance: 95,
      url: 'https://x.com/OpenAI/status/123',
    });
    const d = deps();

    expect(await clusterItem(d, leak)).toBe('created');
    expect(await clusterItem(d, official)).toBe('attached');
    expect(d.llm.judgeSameEvent).not.toHaveBeenCalled();

    const [event] = await handle.db.select({ id: schema.events.id }).from(schema.events);
    const detail = await getEventDetail(handle.db, event!.id);
    expect(detail?.event).toMatchObject({
      titleZh: 'OpenAI 发布 GPT-6',
      firstReportItemId: leak,
      firstReportedAt: hoursAgo(10),
      officialItemId: official,
      officialAt: hoursAgo(6),
      importance: 95,
      bestTier: 'A',
      itemCount: 2,
      sourceCount: 2,
    });
    expect(detail?.timeline.map((row) => row.id)).toEqual([official, leak]);

    const updatedAt = async () =>
      (await handle.pool.query<{ at: Date }>(`select max(updated_at) as at from events`)).rows[0]!
        .at;
    const before = await updatedAt();
    await refreshBuzz(handle.db, now);
    const hot = await listHotEvents(handle.db, now, { limit: 10 });
    expect(hot).toHaveLength(1);
    expect(hot[0]!.buzz).toBeGreaterThan(0);
    expect(await updatedAt()).toEqual(before);
  });

  it('中等相似交给模型判断，判为不同事件时另立新事件', async () => {
    const first = await addDoneItem('lab', {
      titleZh: '某工作室发布新作',
      embedding: vec(1),
      publishedAt: hoursAgo(5),
    });
    const sameEvent = await addDoneItem('news', {
      titleZh: '新作评测汇总',
      embedding: vec(1, 1),
      publishedAt: hoursAgo(4),
    });
    const otherEvent = await addDoneItem('news', {
      titleZh: '同一工作室另一款游戏上线',
      embedding: vec(1, 0, 1),
      publishedAt: hoursAgo(3),
    });
    const judge = vi
      .fn<EventDeps['llm']['judgeSameEvent']>()
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(null);
    const d = deps({ judgeSameEvent: judge });

    expect(await clusterItem(d, first)).toBe('created');
    expect(await clusterItem(d, sameEvent)).toBe('attached');
    expect(await clusterItem(d, otherEvent)).toBe('created');
    expect(judge).toHaveBeenCalledTimes(2);
  });

  it('时间窗外、热榜、无关条目都不归并到已有事件', async () => {
    await addDoneItem('lab', {
      titleZh: '十月版号',
      embedding: vec(1),
      publishedAt: hoursAgo(200),
    });
    await addDoneItem('lab', {
      titleZh: '十一月版号',
      embedding: vec(1),
      publishedAt: hoursAgo(2),
    });
    await addDoneItem('hot', {
      titleZh: '无关热搜',
      embedding: vec(0, 1),
      publishedAt: hoursAgo(1),
    });
    await addDoneItem('news', {
      titleZh: '与 AI 和游戏无关',
      embedding: vec(0, 0, 1),
      publishedAt: hoursAgo(1),
      domains: [],
    });

    const counts = await runClusterBatch(deps());
    expect(counts).toMatchObject({ created: 2, ignored: 2 });
  });
});

describe('每日简报', () => {
  it('前一天发布的条目处理完之前不生成，之后按领域分节生成并可按日期读取', async () => {
    const day = '2026-10-25';
    const discoveredAt = new Date('2026-10-26T01:00:00Z');
    await addDoneItem('lab', {
      titleZh: 'GPT-6 发布',
      embedding: vec(1),
      publishedAt: new Date('2026-10-25T03:00:00Z'),
      discoveredAt,
      importance: 95,
    });
    await addDoneItem('news', {
      titleZh: '某游戏定档',
      embedding: vec(0, 1),
      publishedAt: new Date('2026-10-25T05:00:00Z'),
      discoveredAt,
      domains: ['game'],
    });
    const d = deps();

    await expect(generateDailyBrief(d, day)).rejects.toThrow('没处理完');
    await runClusterBatch(d);
    expect(await generateDailyBrief(d, day)).toBe('generated');
    expect(await generateDailyBrief(d, day)).toBe('exists');

    const brief = await getDailyBrief(handle.db);
    expect(brief).toMatchObject({ day, intro: '今天的看点', previousDay: null, nextDay: null });
    expect(brief?.entries.map((entry) => [entry.domain, entry.event.titleZh])).toEqual([
      ['ai', 'GPT-6 发布'],
      ['game', '某游戏定档'],
    ]);
    expect(brief).toMatchObject({ final: true, coversUntil: new Date('2026-10-25T16:00:00Z') });
  });

  it('白天的版只看到出版时刻、不等没处理完的条目；终版参考上一版，出了终版就不再出白天的版', async () => {
    const day = '2026-10-25';
    await addDoneItem('lab', {
      titleZh: '上午的发布',
      embedding: vec(1),
      publishedAt: new Date('2026-10-25T01:00:00Z'),
      importance: 95,
    });
    const d = deps();
    await runClusterBatch(d);
    await addDoneItem('news', {
      titleZh: '下午的定档',
      embedding: vec(0, 1),
      publishedAt: new Date('2026-10-25T07:00:00Z'),
      domains: ['game'],
    });

    const noon = new Date('2026-10-25T04:00:00Z');
    expect(await generateDailyBrief(d, day, { until: noon })).toBe('generated');
    const partial = await getDailyBrief(handle.db, day);
    expect(partial).toMatchObject({ final: false, coversUntil: noon });
    expect(partial?.entries.map((entry) => entry.event.titleZh)).toEqual(['上午的发布']);
    expect(vi.mocked(d.llm.writeBrief).mock.calls[0]?.[3]).toMatchObject({ scope: '截至 12:00' });

    await expect(generateDailyBrief(d, day)).rejects.toThrow('没处理完');
    await runClusterBatch(d);
    expect(await generateDailyBrief(d, day)).toBe('generated');
    expect(vi.mocked(d.llm.writeBrief).mock.calls[1]?.[3]).toMatchObject({
      scope: '全天',
      previous: { label: '截至 12:00', entries: [{ domain: 'ai', index: 0, comment: '点评 1' }] },
    });
    const final = await getDailyBrief(handle.db, day);
    expect(final?.final).toBe(true);
    expect(final?.entries.map((entry) => entry.event.titleZh)).toEqual([
      '上午的发布',
      '下午的定档',
    ]);
    expect(await generateDailyBrief(d, day, { until: new Date('2026-10-25T06:00:00Z') })).toBe(
      'exists',
    );
  });
});

import {
  claimItemsForStage,
  completeFetchRun,
  createDb,
  getItemDetail,
  listFeedItems,
  listKnownGames,
  requireEnv,
  schema,
  startFetchRun,
  syncDomains,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { FetchedItem, ItemAnalysis, SourceSeed } from '@sheepfold/domain';
import { LlmGatewayError, LlmQuotaError } from '@sheepfold/llm';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runEmbed, runEnrich, runExtract, type PipelineDeps } from '../src/pipeline';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });
const now = new Date();

function seed(slug: string, type: SourceSeed['type'], domains = ['ai']): SourceSeed {
  return {
    slug,
    name: slug,
    type,
    domains,
    tier: 'A',
    language: 'en',
    intervalMinutes: 60,
    enabled: true,
    config: { kind: 'rss', url: `https://${slug}.test/rss` },
  };
}

async function addItem(slug: string, item: Partial<FetchedItem> = {}): Promise<number> {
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
  const externalId = item.externalId ?? `${slug}-${Math.random()}`;
  await completeFetchRun(handle.db, {
    runId,
    sourceId: source!.id,
    finishedAt: now,
    fetched: [
      {
        externalId,
        url: `https://${slug}.test/${externalId}`,
        title: 'GPT-6 released',
        summary: null,
        content: '<p>Short feed text.</p>',
        author: null,
        publishedAt: now,
        raw: {},
        ...item,
      },
    ],
  });
  const [row] = await handle.db
    .select({ id: schema.items.id })
    .from(schema.items)
    .where(eq(schema.items.externalId, externalId));
  return row!.id;
}

const analysis: ItemAnalysis = {
  language: 'en',
  titleZh: 'GPT-6 发布',
  summaryZh: 'OpenAI 发布了 GPT-6。',
  keyPoints: ['能力更强'],
  domains: ['ai'],
  importance: 92,
  importanceReason: '旗舰模型发布',
  games: [],
};

function deps(overrides: Partial<PipelineDeps['llm']> = {}): PipelineDeps {
  return {
    db: handle.db,
    logger,
    now: () => now,
    extract: async () => ({ markdown: 'Extracted full article. '.repeat(50), textLength: 1200 }),
    llm: {
      analyzeItem: vi.fn(async () => analysis),
      translateMarkdown: vi.fn(async () => '完整译文'),
      embed: vi.fn(async () => Array.from({ length: 1024 }, (_, i) => i / 1024)),
      ...overrides,
    },
  };
}

async function stageOf(id: number) {
  const [row] = await handle.db
    .select({
      stage: schema.items.stage,
      attempts: schema.items.stageAttempts,
      failedStage: schema.items.failedStage,
    })
    .from(schema.items)
    .where(eq(schema.items.id, id));
  return row!;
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
    sql`truncate ${schema.llmCalls}, ${schema.games}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [
    seed('lab', 'official'),
    seed('mix', 'media', []),
    seed('hot', 'hotlist'),
  ]);
});

describe('条目处理流程', () => {
  it('依次走完取正文、分析翻译、向量化三个阶段', async () => {
    const id = await addItem('lab');
    const d = deps();

    expect(await runExtract(d, id)).toBe('done');
    expect(await runEnrich(d, id)).toBe('done');
    expect(await runEmbed(d, id)).toBe('done');

    const detail = await getItemDetail(handle.db, id);
    expect(detail).toMatchObject({
      stage: 'done',
      bodySource: 'extracted',
      titleZh: 'GPT-6 发布',
      bodyZh: '完整译文',
      importance: 92,
      itemDomains: ['ai'],
    });
    expect(detail?.body).toContain('Extracted full article.');
  });

  it('订阅正文够长时不去原网页提取；中文正文不翻译', async () => {
    const id = await addItem('lab', { content: `<p>${'中文正文内容。'.repeat(120)}</p>` });
    const extract = vi.fn();
    const d = {
      ...deps({ analyzeItem: vi.fn(async () => ({ ...analysis, language: 'zh' })) }),
      extract,
    };

    await runExtract(d, id);
    await runEnrich(d, id);

    expect(extract).not.toHaveBeenCalled();
    expect(d.llm.translateMarkdown).not.toHaveBeenCalled();
    expect(await getItemDetail(handle.db, id)).toMatchObject({ bodySource: 'feed', bodyZh: null });
  });

  it('条目自身的失败满 3 次后标为失败，中间夹的网关故障不计数', async () => {
    const id = await addItem('lab');
    const malformed = new Error('Colon expected at position 413');
    const d = deps({
      analyzeItem: vi
        .fn<PipelineDeps['llm']['analyzeItem']>()
        .mockRejectedValueOnce(malformed)
        .mockRejectedValueOnce(new LlmGatewayError('Request timed out.'))
        .mockRejectedValue(malformed),
    });
    await runExtract(d, id);

    expect(await runEnrich(d, id)).toBe('retry');
    expect(await runEnrich(d, id)).toBe('deferred');
    expect(await stageOf(id)).toMatchObject({ stage: 'enrich', attempts: 1 });
    expect(await runEnrich(d, id)).toBe('retry');
    expect(await runEnrich(d, id)).toBe('failed');
    expect(await stageOf(id)).toMatchObject({
      stage: 'failed',
      failedStage: 'enrich',
      attempts: 3,
    });
  });

  it('LLM 网关故障期间条目不标为失败，网关恢复后重新认领并处理完', async () => {
    const id = await addItem('lab');
    let gatewayDown = true;
    const unlessDown = async <T>(value: T) => {
      if (gatewayDown) throw new LlmGatewayError('504 openai_error');
      return value;
    };
    const d = deps({
      analyzeItem: vi.fn(() => unlessDown(analysis)),
      embed: vi.fn(() => unlessDown(Array.from({ length: 1024 }, () => 0.5))),
    });
    const minutesLater = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    await runExtract(d, id);

    for (const minute of [0, 16, 32, 48, 64]) {
      expect(await claimItemsForStage(handle.db, 'enrich', 10, minutesLater(minute))).toEqual([id]);
      expect(await runEnrich({ ...d, now: () => minutesLater(minute) }, id)).toBe('deferred');
    }
    expect(await stageOf(id)).toMatchObject({ stage: 'enrich', attempts: 0, failedStage: null });

    expect(await claimItemsForStage(handle.db, 'enrich', 10, minutesLater(80))).toEqual([id]);
    expect(await runEnrich({ ...d, now: () => minutesLater(90) }, id)).toBe('deferred');
    expect(await claimItemsForStage(handle.db, 'enrich', 10, minutesLater(100))).toEqual([]);

    gatewayDown = false;
    expect(await claimItemsForStage(handle.db, 'enrich', 10, minutesLater(106))).toEqual([id]);
    expect(await runEnrich(d, id)).toBe('done');
    expect(await claimItemsForStage(handle.db, 'embed', 10, minutesLater(107))).toEqual([id]);
    expect(await runEmbed(d, id)).toBe('done');
    expect(await getItemDetail(handle.db, id)).toMatchObject({
      stage: 'done',
      titleZh: 'GPT-6 发布',
    });
  });

  it('向量化遇到网关故障同样留在原阶段', async () => {
    const id = await addItem('lab');
    const d = deps({
      embed: vi.fn(async () => Promise.reject(new LlmGatewayError('Connection error.'))),
    });
    await runExtract(d, id);
    await runEnrich(d, id);

    for (let attempt = 0; attempt < 4; attempt++) expect(await runEmbed(d, id)).toBe('deferred');
    expect(await stageOf(id)).toMatchObject({ stage: 'embed', attempts: 0 });
  });

  it('发现满 24 小时还在遇到网关故障的条目照常计数，不会一直停在处理中', async () => {
    const id = await addItem('lab');
    const d = {
      ...deps({
        analyzeItem: vi.fn(async () => Promise.reject(new LlmGatewayError('504 openai_error'))),
      }),
      now: () => new Date(now.getTime() + 24 * 3_600_000),
    };
    await runExtract(d, id);

    expect(await runEnrich(d, id)).toBe('retry');
    expect(await runEnrich(d, id)).toBe('retry');
    expect(await runEnrich(d, id)).toBe('failed');
    expect(await stageOf(id)).toMatchObject({ stage: 'failed', failedStage: 'enrich' });
  });

  it('套餐额度用完时条目一直留着等，过了 24 小时也不计数', async () => {
    const id = await addItem('lab');
    const d = {
      ...deps({ analyzeItem: vi.fn(async () => Promise.reject(new LlmQuotaError())) }),
      now: () => new Date(now.getTime() + 5 * 24 * 3_600_000),
    };
    await runExtract(d, id);

    for (let attempt = 0; attempt < 4; attempt++) expect(await runEnrich(d, id)).toBe('deferred');
    expect(await stageOf(id)).toMatchObject({ stage: 'enrich', attempts: 0 });
  });

  it('历史存档直接跳过；派发时不重复认领', async () => {
    const old = await addItem('lab', { publishedAt: new Date(now.getTime() - 30 * 86_400_000) });
    const fresh = await addItem('lab');

    expect((await stageOf(old)).stage).toBe('skipped');
    expect(await claimItemsForStage(handle.db, 'extract', 10, now)).toEqual([fresh]);
    expect(await claimItemsForStage(handle.db, 'extract', 10, now)).toEqual([]);
    const later = new Date(now.getTime() + 16 * 60_000);
    expect(await claimItemsForStage(handle.db, 'extract', 10, later)).toEqual([fresh]);
  });
});

describe('快讯', () => {
  async function processed(slug: string, result: Partial<ItemAnalysis>) {
    const id = await addItem(slug);
    const d = deps({ analyzeItem: vi.fn(async () => ({ ...analysis, ...result })) });
    await runExtract(d, id);
    await runEnrich(d, id);
    await runEmbed(d, id);
    return id;
  }

  it('只收处理完成、有领域、非热榜的条目，并支持领域和重要筛选', async () => {
    const aiImportant = await processed('lab', { domains: [], importance: 90 });
    const game = await processed('mix', { domains: ['game'], importance: 50 });
    const offDomain = await processed('mix', { domains: [] });
    await processed('hot', { domains: ['ai'] });
    await addItem('lab');

    const [off] = await handle.db
      .select({ stage: schema.items.stage, embedding: schema.items.embedding })
      .from(schema.items)
      .where(eq(schema.items.id, offDomain));
    expect(off).toEqual({ stage: 'done', embedding: null });

    const all = await listFeedItems(handle.db, { limit: 10 });
    expect(all.map((i) => i.id).sort()).toEqual([aiImportant, game].sort());
    expect(
      (await listFeedItems(handle.db, { domain: 'game', limit: 10 })).map((i) => i.id),
    ).toEqual([game]);
    expect(
      (await listFeedItems(handle.db, { importantOnly: true, limit: 10 })).map((i) => i.id),
    ).toEqual([aiImportant]);
  });

  it('按游标翻页', async () => {
    const first = await processed('lab', {});
    const second = await processed('lab', {});
    const [top] = await listFeedItems(handle.db, { limit: 1 });
    expect(top?.id).toBe(second);
    const next = await listFeedItems(handle.db, { limit: 1, before: { at: top!.at, id: top!.id } });
    expect(next.map((i) => i.id)).toEqual([first]);
  });
});

describe('关联游戏', () => {
  it('游戏领域的条目关联到提到的游戏，原文里没有的 appid 不采用', async () => {
    const id = await addItem('mix', {
      title: 'Worst Class Ever demo tops Next Fest',
      content: '<p>Wishlist it: https://store.steampowered.com/app/5175310/Worst_Class_Ever/</p>',
    });
    const d = deps({
      analyzeItem: vi.fn(async () => ({
        ...analysis,
        domains: ['game'],
        games: [
          { name: 'Worst Class Ever', nameZh: '我带过的最差一届', steamAppId: 5175310, main: true },
          {
            name: 'Needle In A Haystack Simulator',
            nameZh: null,
            steamAppId: 5159870,
            main: false,
          },
        ],
      })),
    });
    await runExtract(d, id);
    await runEnrich(d, id);
    const linked = await handle.db
      .select({
        name: schema.games.name,
        steamAppId: schema.games.steamAppId,
        aliases: schema.games.aliases,
        main: schema.gameMentions.main,
      })
      .from(schema.gameMentions)
      .innerJoin(schema.games, eq(schema.games.id, schema.gameMentions.gameId))
      .where(eq(schema.gameMentions.itemId, id))
      .orderBy(schema.games.name);
    expect(linked).toEqual([
      { name: 'Needle In A Haystack Simulator', steamAppId: null, aliases: [], main: false },
      { name: 'Worst Class Ever', steamAppId: 5175310, aliases: ['我带过的最差一届'], main: true },
    ]);
  });

  it('正文用简称提到的已知游戏，作为标准名交给模型', async () => {
    await handle.db.insert(schema.games).values({
      name: 'Probably Stolen - Cyberpunk Shopkeeper Sim',
      nameZh: '深空当铺：可能是偷的',
    });
    const id = await addItem('hot', {
      title: '我是奸商',
      content: '<p>游戏：《深空当铺》</p>',
    });
    const analyzeItem = vi.fn(async () => ({ ...analysis, domains: ['game'] }));
    const d = { ...deps({ analyzeItem }), knownGames: () => listKnownGames(handle.db) };
    await runExtract(d, id);
    await runEnrich(d, id);
    expect(analyzeItem).toHaveBeenCalledWith(
      expect.objectContaining({
        knownGames: [
          expect.objectContaining({
            name: 'Probably Stolen - Cyberpunk Shopkeeper Sim',
            nameZh: '深空当铺：可能是偷的',
          }),
        ],
      }),
    );
  });

  it('不属于游戏领域的条目不关联', async () => {
    const id = await addItem('lab');
    const d = deps({
      analyzeItem: vi.fn(async () => ({
        ...analysis,
        games: [{ name: 'Some Game', nameZh: null, steamAppId: null, main: true }],
      })),
    });
    await runExtract(d, id);
    await runEnrich(d, id);
    const linked = await handle.db
      .select()
      .from(schema.gameMentions)
      .where(eq(schema.gameMentions.itemId, id));
    expect(linked).toEqual([]);
  });
});

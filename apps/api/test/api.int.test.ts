import {
  createDb,
  requireEnv,
  schema,
  syncDomains,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import { shanghaiDay, shiftDay } from '@sheepfold/domain';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerRoutes } from '../src/routes';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
let app: FastifyInstance;

const TEST_DOMAINS = [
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
];

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
  await syncDomains(handle.db, TEST_DOMAINS);
  await handle.db.execute(
    sql`truncate ${schema.dailyBriefs}, ${schema.events}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [
    {
      slug: 'news',
      name: '游戏媒体',
      type: 'media',
      domains: ['game'],
      tier: 'B',
      language: 'zh',
      intervalMinutes: 60,
      enabled: true,
      config: { kind: 'rss', url: 'https://news.test/rss' },
    },
  ]);
  const [source] = await handle.db.select({ id: schema.sources.id }).from(schema.sources);
  await handle.db.insert(schema.items).values({
    sourceId: source!.id,
    externalId: '1',
    url: 'https://news.test/1',
    title: 'Pikmin 4 Switch 2 Edition announced',
    titleZh: '《皮克敏 4》Switch 2 版公布',
    summaryZh: '任天堂公布了新版本。',
    body: 'Original body',
    bodyZh: '中文正文',
    stage: 'done',
    itemDomains: ['game'],
    importance: 75,
  });
  await handle.db.execute(
    sql`truncate ${schema.modelRankings}, ${schema.llmBenchmarks} restart identity`,
  );
  await handle.db.insert(schema.llmBenchmarks).values({
    day: '2026-10-26',
    modelId: 'm1',
    name: 'Model One',
    creator: 'Lab',
    intelligenceIndex: 70,
  });
  await handle.db.insert(schema.modelRankings).values({
    source: 'artificial_analysis',
    arena: 'text_to_speech',
    publishDate: '2026-10-26',
    rank: 1,
    modelName: 'Voice One',
    rating: 1150,
  });
  app = Fastify();
  await registerRoutes(app, {
    db: handle.db,
    siteUrl: 'https://sheepfold.test',
    rateLimitPerMinute: 1000,
    fullText: true,
  });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

async function mcp(method: string, params: Record<string, unknown> = {}) {
  const response = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return response.json() as { result?: Record<string, unknown>; error?: unknown };
}

describe('REST', () => {
  it('搜索支持中英文关键词，结果带前台链接', async () => {
    const response = await app.inject({ url: '/api/search?q=皮克敏' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.items).toMatchObject([
      { titleZh: '《皮克敏 4》Switch 2 版公布', link: 'https://sheepfold.test/items/1' },
    ]);
    expect((await app.inject({ url: '/api/search?q=pikmin switch' })).json().items).toHaveLength(1);
  });

  it('条目默认不带正文，body=1 时带原文和译文', async () => {
    expect((await app.inject({ url: '/api/items/1' })).json()).not.toHaveProperty('body');
    expect((await app.inject({ url: '/api/items/1?body=1' })).json()).toMatchObject({
      body: 'Original body',
      bodyZh: '中文正文',
    });
  });

  it('参数不对返回 400，不存在返回 404', async () => {
    expect((await app.inject({ url: '/api/hot?domain=finance' })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/events/999' })).statusCode).toBe(404);
  });
});

describe('模型排行', () => {
  it('按来源取榜单并注明出处，榜单不属于该来源时 404', async () => {
    const aa = await app.inject({
      url: '/api/columns/models?source=artificial_analysis&arena=text_to_speech',
    });
    expect(aa.json()).toMatchObject({
      rows: [{ modelName: 'Voice One' }],
      attribution: expect.stringContaining('artificialanalysis.ai'),
    });
    expect(
      (await app.inject({ url: '/api/columns/models?source=lmarena&arena=text_to_speech' }))
        .statusCode,
    ).toBe(404);
    expect((await app.inject({ url: '/api/columns/llm-benchmarks' })).json()).toMatchObject({
      day: '2026-10-26',
      rows: [{ name: 'Model One', intelligenceIndex: 70 }],
    });
  });
});

describe('MCP', () => {
  it('列出只读工具并能调用', async () => {
    const list = await mcp('tools/list');
    const tools =
      (list.result?.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[]) ?? [];
    expect(tools.map((t) => t.name)).toContain('search');
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);

    expect(tools.map((t) => t.name)).toContain('get_llm_benchmarks');
    const call = await mcp('tools/call', { name: 'search', arguments: { query: '皮克敏' } });
    const content = call.result?.content as { type: string; text: string }[];
    expect(JSON.parse(content[0]!.text).items).toHaveLength(1);
  });
});

describe('配件行情', () => {
  let modelId: number;

  beforeAll(async () => {
    const db = handle.db;
    await db.execute(
      sql`truncate ${schema.pcPartPrices}, ${schema.pcPartListings}, ${schema.pcPartModels} restart identity cascade`,
    );
    const [model] = await db
      .insert(schema.pcPartModels)
      .values({
        category: 'gpu',
        name: 'RTX 5070 12GB',
        nameKey: 'rtx507012gb',
        tier: 'mainstream',
      })
      .returning({ id: schema.pcPartModels.id });
    await db.insert(schema.pcPartModels).values({
      category: 'gpu',
      name: '已隐藏的显卡',
      nameKey: '已隐藏的显卡',
      tier: 'entry',
      hidden: true,
    });
    modelId = model!.id;
    const [jd, outOfStock] = await db
      .insert(schema.pcPartListings)
      .values([
        {
          modelId,
          platform: 'jd' as const,
          itemId: '100012345678',
          url: 'https://item.jd.com/100012345678.html',
          title: '七彩虹 RTX 5070 12GB',
          shop: '七彩虹京东自营旗舰店',
        },
        {
          modelId,
          platform: 'jd' as const,
          itemId: '100087654321',
          url: 'https://item.jd.com/100087654321.html',
          title: '华硕 RTX 5070 12GB',
          shop: '华硕京东自营官方旗舰店',
        },
      ])
      .returning({ id: schema.pcPartListings.id });
    const today = shanghaiDay(new Date());
    await db.insert(schema.pcPartPrices).values([
      {
        listingId: jd!.id,
        day: shiftDay(today, -200),
        price: 7199,
        finalPrice: 7000,
        inStock: true,
      },
      {
        listingId: jd!.id,
        day: shiftDay(today, -90),
        price: 6199,
        finalPrice: 6000,
        inStock: true,
      },
      {
        listingId: jd!.id,
        day: shiftDay(today, -30),
        price: 5199,
        finalPrice: 5000,
        inStock: true,
      },
      { listingId: jd!.id, day: today, price: 4699, finalPrice: 4500, inStock: true },
      {
        listingId: outOfStock!.id,
        day: today,
        price: 4599,
        finalPrice: 4400,
        inStock: false,
      },
    ]);
  });

  it('榜单带各平台当前价、最低价、涨跌和前台链接，不含隐藏的型号', async () => {
    const response = await app.inject({ url: '/api/columns/pc-parts?category=gpu' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.note).toContain('到手价');
    expect(body.models).toHaveLength(1);
    expect(body.models[0]).toMatchObject({
      id: modelId,
      name: 'RTX 5070 12GB',
      categoryLabel: '显卡',
      tierLabel: '主流',
      platforms: { jd: { price: 4500 } },
      lowest: { platform: 'jd', price: 4500 },
      link: `https://sheepfold.test/columns/pc-parts/${modelId}`,
    });
    expect(body.models[0].change30).toBeCloseTo(-0.1);
    expect(body.models[0].change90).toBeCloseTo(-0.25);
    expect(body.models[0]).not.toHaveProperty('series');
    const withSeries = (await app.inject({ url: '/api/columns/pc-parts?series=1' })).json();
    const today = shanghaiDay(new Date());
    expect(withSeries.models[0].series).toEqual([
      { day: shiftDay(today, -90), price: 6000 },
      { day: shiftDay(today, -30), price: 5000 },
      { day: today, price: 4500 },
    ]);
    expect((await app.inject({ url: '/api/columns/pc-parts?category=cpu' })).json().models).toEqual(
      [],
    );
    expect((await app.inject({ url: '/api/columns/pc-parts?category=phone' })).statusCode).toBe(
      400,
    );
  });

  it('详情带每款商品的价格，days 只留最近几天；不存在的返回 404', async () => {
    const detail = (await app.inject({ url: `/api/columns/pc-parts/${modelId}` })).json();
    expect(detail.listings.map((l: { itemId: string }) => l.itemId)).toEqual([
      '100012345678',
      '100087654321',
    ]);
    expect(detail.listings[0].prices).toHaveLength(4);
    expect(detail.platformSeries.jd).toHaveLength(4);
    expect(detail.change90).toBeCloseTo(-0.25);
    const recent = (await app.inject({ url: `/api/columns/pc-parts/${modelId}?days=7` })).json();
    expect(recent.listings[0].prices).toHaveLength(1);
    expect(recent.series).toHaveLength(1);
    expect((await app.inject({ url: '/api/columns/pc-parts/999' })).statusCode).toBe(404);
  });

  it('MCP 工具说明写明价格口径，能取榜单和详情', async () => {
    const tools = ((await mcp('tools/list')).result?.tools ?? []) as {
      name: string;
      description: string;
    }[];
    const list = tools.find((tool) => tool.name === 'list_pc_part_prices');
    expect(list?.description).toContain('购物党');
    expect(tools.map((tool) => tool.name)).toContain('get_pc_part');

    const call = await mcp('tools/call', {
      name: 'get_pc_part',
      arguments: { id: modelId, days: 7 },
    });
    const content = call.result?.content as { type: string; text: string }[];
    const detail = JSON.parse(content[0]!.text);
    expect(detail).toMatchObject({
      name: 'RTX 5070 12GB',
      lowest: { platform: 'jd', price: 4500 },
    });
    expect(detail.series).toHaveLength(1);
  });
});

describe('限流', () => {
  it('超过每分钟上限返回 429', async () => {
    const limited = Fastify();
    await registerRoutes(limited, {
      db: handle.db,
      siteUrl: 'https://sheepfold.test',
      rateLimitPerMinute: 2,
      fullText: true,
    });
    const codes = [];
    for (let i = 0; i < 3; i++)
      codes.push((await limited.inject({ url: '/api/health' })).statusCode);
    await limited.close();
    expect(codes).toEqual([200, 200, 429]);
  });
});

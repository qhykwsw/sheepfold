import { createDb, type ItemDetail } from '@sheepfold/db';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { registerRoutes } from '../src/routes';

const ITEM: ItemDetail = {
  id: 1,
  url: 'https://news.test/1',
  title: 'Pikmin 4 Switch 2 Edition announced',
  titleZh: '《皮克敏 4》Switch 2 版公布',
  summaryZh: '任天堂公布了新版本。',
  keyPoints: ['明年发售'],
  body: 'Original body',
  bodyZh: '中文正文',
  bodySource: 'feed',
  language: 'en',
  importance: 75,
  importanceReason: '一线厂商的新作',
  itemDomains: ['game'],
  tags: [],
  author: null,
  publishedAt: new Date('2026-10-26T00:00:00Z'),
  discoveredAt: new Date('2026-10-26T00:10:00Z'),
  stage: 'done',
  eventId: null,
  eventTitleZh: null,
  eventSourceCount: null,
  eventItemCount: null,
  sourceName: '游戏媒体',
  sourceType: 'media',
  sourceTier: 'B',
};

vi.mock('@sheepfold/db', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getItemDetail: vi.fn(async () => ITEM),
}));

async function buildApp(fullText: boolean) {
  const { db, close } = createDb('postgres://127.0.0.1:1/unused');
  const app = Fastify();
  app.addHook('onClose', close);
  await registerRoutes(app, {
    db,
    siteUrl: 'https://sheepfold.test',
    rateLimitPerMinute: 1000,
    fullText,
  });
  return app;
}
type App = Awaited<ReturnType<typeof buildApp>>;

async function mcp(app: App, method: string, params: Record<string, unknown> = {}) {
  const response = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return response.json().result;
}

async function itemWithBody(app: App) {
  const rest = (await app.inject({ url: '/api/items/1?body=1' })).json();
  const call = await mcp(app, 'tools/call', {
    name: 'get_item',
    arguments: { id: 1, include_body: true },
  });
  return { rest, mcp: JSON.parse(call.content[0].text) };
}

it('robots.txt 整站禁止收录', async () => {
  const app = await buildApp(true);
  const response = await app.inject({ url: '/robots.txt' });
  await app.close();

  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toMatch(/^text\/plain/);
  expect(response.body.trim().split('\n')).toEqual(['User-agent: *', 'Disallow: /']);
});

describe('全文开关', () => {
  it('打开时 REST 和 MCP 都返回原文和译文', async () => {
    const app = await buildApp(true);
    const result = await itemWithBody(app);
    await app.close();

    for (const item of [result.rest, result.mcp]) {
      expect(item).toMatchObject({ body: 'Original body', bodyZh: '中文正文' });
    }
  });

  it('关掉时正文和译文是 null，标题、摘要、要点、重要度说明和原文链接照常', async () => {
    const app = await buildApp(false);
    const result = await itemWithBody(app);
    const tools: { name: string; description: string }[] = (await mcp(app, 'tools/list')).tools;
    await app.close();

    for (const item of [result.rest, result.mcp]) {
      expect(item).toMatchObject({
        body: null,
        bodyZh: null,
        titleZh: ITEM.titleZh,
        summaryZh: ITEM.summaryZh,
        keyPoints: ITEM.keyPoints,
        importanceReason: ITEM.importanceReason,
        url: ITEM.url,
      });
    }
    expect(tools.find((tool) => tool.name === 'get_item')?.description).toContain('不提供正文');
  });
});

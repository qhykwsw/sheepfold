import {
  completeFetchRun,
  createDb,
  requireEnv,
  schema,
  startFetchRun,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { FetchedItem } from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const now = new Date('2026-10-26T04:30:00Z');

async function ingest(slug: string, fetched: FetchedItem[]) {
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
  return completeFetchRun(handle.db, { runId, sourceId: source!.id, fetched, finishedAt: now });
}

const paper = (externalId: string, tags: string[]): FetchedItem => ({
  externalId,
  url: 'https://arxiv.org/abs/2610.12345',
  title: 'SkillPyramid',
  summary: null,
  content: null,
  author: null,
  publishedAt: now,
  tags,
  raw: {},
});

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.events}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(
    handle.db,
    ['arxiv-cs-ai', 'arxiv-cs-cl'].map((slug) => ({
      slug,
      name: slug,
      type: 'research' as const,
      domains: ['ai' as const],
      tier: 'B' as const,
      language: 'en',
      intervalMinutes: 60,
      enabled: true,
      config: { kind: 'rss' as const, url: `https://rss.arxiv.org/rss/${slug}` },
    })),
  );
  // 先让两个信源各有一条别的条目，避免被当成首次抓取
  await ingest('arxiv-cs-ai', [{ ...paper('seed-ai', []), url: 'https://example.com/a' }]);
  await ingest('arxiv-cs-cl', [{ ...paper('seed-cl', []), url: 'https://example.com/b' }]);
});

describe('同信源去重', () => {
  it('信源换了抓取方式、外部 ID 变了，同一链接不再重收', async () => {
    const article = { ...paper('https://example.com/?p=1', []), url: 'https://example.com/post/' };
    expect(await ingest('arxiv-cs-ai', [article])).toEqual({ itemsNew: 1 });
    expect(await ingest('arxiv-cs-ai', [{ ...article, externalId: 'feedly:abc' }])).toEqual({
      itemsNew: 0,
    });
  });
});

describe('跨信源去重', () => {
  it('同一篇论文在两个分类订阅里出现，只收一条，标签取并集', async () => {
    expect(await ingest('arxiv-cs-cl', [paper('oai:2610.12345v1', ['cs.CL', 'cs.AI'])])).toEqual({
      itemsNew: 1,
    });
    expect(await ingest('arxiv-cs-ai', [paper('oai:2610.12345v1', ['cs.AI', 'cs.LG'])])).toEqual({
      itemsNew: 0,
    });
    const rows = await handle.db
      .select({ tags: schema.items.tags, canonicalKey: schema.items.canonicalKey })
      .from(schema.items)
      .where(eq(schema.items.canonicalKey, 'arxiv:2610.12345'));
    expect(rows).toEqual([{ canonicalKey: 'arxiv:2610.12345', tags: ['cs.AI', 'cs.CL', 'cs.LG'] }]);
  });
});

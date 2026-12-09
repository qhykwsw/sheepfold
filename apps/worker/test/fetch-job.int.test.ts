import {
  addConfigVersion,
  claimDueSources,
  createDb,
  getSourceWithConfig,
  listSourceConfigs,
  requireEnv,
  schema,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { FetchedItem, SourceSeed } from '@sheepfold/domain';
import { SourceFetchError } from '@sheepfold/sources';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runFetchJob, type Fetcher } from '../src/fetch-job';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });

const seed: SourceSeed = {
  slug: 'openai-news',
  name: 'OpenAI News',
  type: 'official',
  domains: ['ai'],
  tier: 'S',
  language: 'en',
  intervalMinutes: 60,
  enabled: true,
  config: { kind: 'rss', url: 'https://openai.com/news/rss.xml' },
};

function item(id: string): FetchedItem {
  return {
    externalId: id,
    url: `https://openai.com/index/${id}`,
    title: id,
    summary: null,
    content: null,
    author: null,
    publishedAt: null,
    raw: {},
  };
}

async function sourceId(slug = seed.slug) {
  const [row] = await handle.db
    .select({ id: schema.sources.id })
    .from(schema.sources)
    .where(eq(schema.sources.slug, slug));
  return row!.id;
}

async function source() {
  return (await getSourceWithConfig(handle.db, await sourceId()))!.source;
}

const failing: Fetcher = async () => {
  throw new SourceFetchError('http', 'HTTP 503');
};

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [seed]);
});

describe('runFetchJob', () => {
  it('成功时写入新条目，按外部 ID 去重', async () => {
    const id = await sourceId();
    const first = await runFetchJob(
      { db: handle.db, logger, fetcher: async () => [item('a'), item('b')] },
      { sourceId: id, trigger: 'schedule' },
    );
    const second = await runFetchJob(
      { db: handle.db, logger, fetcher: async () => [item('b'), item('c')] },
      { sourceId: id, trigger: 'manual' },
    );

    expect(first).toMatchObject({ status: 'succeeded', itemsFetched: 2, itemsNew: 2 });
    expect(second).toMatchObject({ status: 'succeeded', itemsFetched: 2, itemsNew: 1 });
    const [{ count }] = (
      await handle.db.execute<{ count: number }>(
        sql`select count(*)::int as count from ${schema.items}`,
      )
    ).rows as [{ count: number }];
    expect(count).toBe(3);
    expect(await source()).toMatchObject({ health: 'healthy', consecutiveFailures: 0 });
  });

  it('连续失败 3 次成为失效信源，之后一次成功即恢复', async () => {
    const id = await sourceId();
    const deps = { db: handle.db, logger, fetcher: failing };

    await runFetchJob(deps, { sourceId: id, trigger: 'schedule' });
    expect(await source()).toMatchObject({ health: 'failing', consecutiveFailures: 1 });
    await runFetchJob(deps, { sourceId: id, trigger: 'schedule' });
    await runFetchJob(deps, { sourceId: id, trigger: 'schedule' });
    expect(await source()).toMatchObject({ health: 'broken', consecutiveFailures: 3 });

    const [run] = await handle.db
      .select()
      .from(schema.fetchRuns)
      .where(eq(schema.fetchRuns.status, 'failed'))
      .limit(1);
    expect(run).toMatchObject({ errorKind: 'http', errorMessage: 'HTTP 503' });

    await runFetchJob(
      { db: handle.db, logger, fetcher: async () => [item('a')] },
      { sourceId: id, trigger: 'manual' },
    );
    expect(await source()).toMatchObject({ health: 'healthy', consecutiveFailures: 0 });
  });

  it('停用的信源跳过定时抓取，但允许手动抓取', async () => {
    const id = await sourceId();
    await handle.db.update(schema.sources).set({ enabled: false }).where(eq(schema.sources.id, id));
    const fetcher = async () => [item('a')];

    expect(
      await runFetchJob({ db: handle.db, logger, fetcher }, { sourceId: id, trigger: 'schedule' }),
    ).toMatchObject({ status: 'skipped' });
    expect(
      await runFetchJob({ db: handle.db, logger, fetcher }, { sourceId: id, trigger: 'manual' }),
    ).toMatchObject({ status: 'succeeded' });
  });
});

describe('syncSeedSources', () => {
  it('清单没改动时不覆盖 agent 修好的配置；清单改动后追加新版本', async () => {
    const id = await sourceId();
    const agentConfigId = await addConfigVersion(
      handle.db,
      id,
      { kind: 'rss', url: 'https://openai.com/news/rss-fixed.xml' },
      'agent',
    );

    await syncSeedSources(handle.db, [seed]);
    expect((await getSourceWithConfig(handle.db, id))!.source.currentConfigId).toBe(agentConfigId);

    await syncSeedSources(handle.db, [
      { ...seed, config: { kind: 'rsshub', route: '/openai/news' } },
    ]);
    const versions = await listSourceConfigs(handle.db, id);
    expect(versions.map((v) => [v.version, v.author])).toEqual([
      [3, 'seed'],
      [2, 'agent'],
      [1, 'seed'],
    ]);
    expect((await getSourceWithConfig(handle.db, id))!.config?.spec).toEqual({
      kind: 'rsshub',
      route: '/openai/news',
    });
  });

  it('再次同步不改动后台设置的启停状态', async () => {
    const id = await sourceId();
    await handle.db.update(schema.sources).set({ enabled: false }).where(eq(schema.sources.id, id));
    await syncSeedSources(handle.db, [seed]);
    expect((await source()).enabled).toBe(false);
  });
});

describe('claimDueSources', () => {
  it('只认领到期且启用的信源，并顺延下次抓取时间', async () => {
    await syncSeedSources(handle.db, [{ ...seed, slug: 'disabled-source', enabled: false }]);
    const now = new Date('2026-10-26T08:00:00Z');

    const claimed = await claimDueSources(handle.db, now);
    expect(claimed.map((s) => s.slug)).toEqual(['openai-news']);
    expect(claimed[0]?.nextFetchAt).toEqual(new Date('2026-10-26T09:00:00Z'));
    expect(await claimDueSources(handle.db, now)).toEqual([]);
  });
});

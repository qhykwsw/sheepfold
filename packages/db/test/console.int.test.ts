import type { FetchedItem, SourceSeed } from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  completeFetchRun,
  createDb,
  failFetchRun,
  getPcPartPlatformStatuses,
  getPipelineBacklog,
  listAgentDaily,
  listFetchDaily,
  listIntakeByDomain,
  listLatestAgentRunByKind,
  requireEnv,
  schema,
  setPcPartPlatformState,
  startAgentRun,
  startFetchRun,
  syncSeedSources,
  updateAgentRun,
  type DbHandle,
} from '../src/index';
import { runMigrations } from '../src/migrate';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;

const at = (day: string, hour = 10) =>
  new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+08:00`);

const seed = (slug: string): SourceSeed => ({
  slug,
  name: slug,
  type: 'media',
  domains: [],
  tier: 'A',
  language: 'en',
  intervalMinutes: 60,
  enabled: true,
  config: { kind: 'rss', url: `https://${slug}.test/rss` },
});

async function sourceId(slug: string) {
  const [row] = await handle.db
    .select({ id: schema.sources.id })
    .from(schema.sources)
    .where(eq(schema.sources.slug, slug));
  return row!.id;
}

const item = (externalId: string, publishedAt: Date): FetchedItem => ({
  externalId,
  url: `https://example.test/${externalId}`,
  title: externalId,
  summary: null,
  content: null,
  author: null,
  publishedAt,
  raw: {},
});

async function fetchOnce(slug: string, when: Date, fetched: FetchedItem[] | 'failed') {
  const id = await sourceId(slug);
  const runId = await startFetchRun(handle.db, {
    sourceId: id,
    configId: null,
    trigger: 'schedule',
    startedAt: when,
  });
  if (fetched === 'failed') {
    await failFetchRun(handle.db, {
      runId,
      sourceId: id,
      errorKind: 'network',
      errorMessage: '连不上',
      finishedAt: when,
    });
  } else {
    await completeFetchRun(handle.db, { runId, sourceId: id, fetched, finishedAt: when });
  }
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
    sql`truncate ${schema.sources}, ${schema.agentRuns}, ${schema.pcPartPlatformStates} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [seed('alpha'), seed('beta')]);
});

describe('后台的只读查询', () => {
  it('每天收录按领域分：一个领域记领域，几个领域记跨领域，没有领域记无领域；按北京时间分天', async () => {
    // 先抓一次空的，后面的条目就不会被当成首次抓取的历史存档
    await fetchOnce('alpha', at('2026-11-09'), []);
    await fetchOnce('alpha', at('2026-11-10', 1), [
      item('a', at('2026-11-10', 1)),
      item('b', at('2026-11-10', 1)),
      item('c', at('2026-11-10', 1)),
    ]);
    // 北京时间 11 日 0 点 30 分，UTC 还是 10 日
    await fetchOnce('alpha', new Date('2026-11-10T16:30:00Z'), [item('d', at('2026-11-10', 23))]);
    await handle.db.execute(sql`update items set item_domains = '{ai}' where external_id = 'a'`);
    await handle.db.execute(
      sql`update items set item_domains = '{ai,game}' where external_id = 'b'`,
    );

    const rows = await listIntakeByDomain(handle.db, at('2026-11-10', 0));
    expect(rows).toEqual(
      expect.arrayContaining([
        { day: '2026-11-10', category: 'ai', items: 1 },
        { day: '2026-11-10', category: '_multi', items: 1 },
        { day: '2026-11-10', category: '_none', items: 1 },
        { day: '2026-11-11', category: '_none', items: 1 },
      ]),
    );
    expect(rows).toHaveLength(4);
  });

  it('处理积压：各阶段排队的条目、最早进来的时间，标为失败的分近 24 小时和累计', async () => {
    const now = at('2026-11-12', 12);
    await fetchOnce('alpha', at('2026-11-09'), []);
    await fetchOnce('alpha', at('2026-11-12', 9), [item('e1', at('2026-11-12', 9))]);
    await fetchOnce('alpha', at('2026-11-12', 11), [
      item('e2', at('2026-11-12', 11)),
      item('f1', at('2026-11-12', 11)),
      item('f2', at('2026-11-12', 11)),
    ]);
    await handle.db.execute(sql`update items set stage = 'enrich' where external_id = 'e2'`);
    await handle.db.execute(
      sql`update items set stage = 'failed', failed_stage = 'enrich' where external_id in ('f1', 'f2')`,
    );
    // updated_at 由触发器写成当前时刻，这里绕过触发器改
    await handle.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update items set updated_at = ${at('2026-11-12', 11)} where external_id = 'f1'`,
      );
      await tx.execute(
        sql`update items set updated_at = ${at('2026-11-10')} where external_id = 'f2'`,
      );
    });

    const backlog = await getPipelineBacklog(handle.db, now);
    expect(backlog).toMatchObject({
      extract: 1,
      enrich: 1,
      embed: 0,
      failedLastDay: 1,
      failedTotal: 2,
    });
    expect(backlog.oldestAt).toEqual(at('2026-11-12', 9));
  });

  it('每天抓取的成败，可以只看一个信源', async () => {
    await fetchOnce('alpha', at('2026-11-10'), []);
    await fetchOnce('alpha', at('2026-11-10', 11), 'failed');
    await fetchOnce('beta', at('2026-11-10'), 'failed');
    await fetchOnce('beta', at('2026-11-11'), []);

    expect(await listFetchDaily(handle.db, at('2026-11-10', 0))).toEqual([
      { day: '2026-11-10', succeeded: 1, failed: 2, running: 0 },
      { day: '2026-11-11', succeeded: 1, failed: 0, running: 0 },
    ]);
    expect(await listFetchDaily(handle.db, at('2026-11-10', 0), await sourceId('alpha'))).toEqual([
      { day: '2026-11-10', succeeded: 1, failed: 1, running: 0 },
    ]);
  });

  it('agent 任务每天的成败和当天最后一次；每种任务最近一次跑完的结果', async () => {
    const run = async (
      startedAt: Date,
      status: 'succeeded' | 'failed' | 'running',
      note: string,
    ) => {
      const id = await startAgentRun(handle.db, {
        kind: 'review_events',
        subject: null,
        executor: 'dsh',
        model: 'test',
        startedAt,
      });
      if (status !== 'running')
        await updateAgentRun(handle.db, id, {
          status,
          ...(status === 'failed' ? { error: note } : { summary: note }),
          finishedAt: startedAt,
        });
      return id;
    };
    await run(at('2026-11-10', 7), 'failed', '超时');
    const last10 = await run(at('2026-11-10', 9), 'succeeded', '合并 3 次');
    const last11 = await run(at('2026-11-11', 7), 'failed', '没有给出结果');
    await run(at('2026-11-11', 9), 'running', '');

    const daily = await listAgentDaily(handle.db, at('2026-11-10', 0));
    expect(daily.find((row) => row.day === '2026-11-10')).toMatchObject({
      runs: 2,
      succeeded: 1,
      failed: 1,
      lastStatus: 'succeeded',
      lastId: last10,
      lastSummary: '合并 3 次',
    });
    expect(daily.find((row) => row.day === '2026-11-11')).toMatchObject({
      runs: 2,
      failed: 1,
      running: 1,
      lastStatus: 'running',
    });

    const [latest] = await listLatestAgentRunByKind(handle.db);
    expect(latest).toMatchObject({
      kind: 'review_events',
      id: last11,
      status: 'failed',
      error: '没有给出结果',
    });
    expect(latest!.startedAt).toEqual(at('2026-11-11', 7));
  });

  it('配件行情的平台从没有状态行时 seen 为假，记过状态之后为真', async () => {
    const before = await getPcPartPlatformStatuses(handle.db, at('2026-11-10'));
    expect(before.map((status) => [status.platform, status.state, status.seen])).toEqual([
      ['jd', 'ok', false],
    ]);
    await setPcPartPlatformState(handle.db, 'jd', 'ok', null, at('2026-11-10'));
    const after = await getPcPartPlatformStatuses(handle.db, at('2026-11-10'));
    expect(after.map((status) => status.seen)).toEqual([true]);
  });
});

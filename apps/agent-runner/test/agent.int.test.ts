import {
  claimItemsForStage,
  createDb,
  findSourceBySlug,
  getAgentRun,
  listAgentRuns,
  listSourcesNeedingRepair,
  recordAgentAction,
  startAgentRun,
  getEventDetail,
  requireEnv,
  schema,
  syncDomains,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import {
  AGENT_TIMEOUT_MINUTES,
  type FetchedItem,
  type SourceConfig,
  type SourceSeed,
} from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { readdir } from 'node:fs/promises';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../src/codex';
import { CommandError, type CommandDeps } from '../src/commands';
import { eventsDetach, eventsMerge, eventsSplit } from '../src/events';
import { itemsRequeueFailed } from '../src/items';
import { sourceApply } from '../src/sources';
import { topicsAssign, topicsCreate, topicsMerge, trendsSave } from '../src/topics';
import { selectTrendTopics } from '../src/trends';
import { parseReport, runAgentTask, type RunnerDeps } from '../src/runner';
import type { CodeWorkspace } from '../src/workspace';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const logger = pino({ level: 'silent' });
const now = new Date('2026-10-26T02:30:00Z');

const item = (title: string): FetchedItem => ({
  externalId: title,
  url: `https://example.com/${encodeURIComponent(title)}`,
  title,
  summary: null,
  content: null,
  author: null,
  publishedAt: now,
  raw: {},
});

function seed(slug: string, config: SourceConfig): SourceSeed {
  return {
    slug,
    name: slug,
    type: 'media',
    domains: ['game'],
    tier: 'B',
    language: 'zh',
    intervalMinutes: 60,
    enabled: true,
    config,
  };
}

function commandDeps(fetcher: CommandDeps['fetcher'], runId: number | null = null): CommandDeps {
  return { db: handle.db, fetcher, runId, now: () => now };
}

async function sourceId(slug: string) {
  return (await findSourceBySlug(handle.db, slug))!.id;
}

async function addEvent(titles: string[]): Promise<{ eventId: number; itemIds: number[] }> {
  const src = await sourceId('news');
  const [event] = await handle.db
    .insert(schema.events)
    .values({
      titleZh: titles[0]!,
      domains: ['game'],
      importance: 60,
      bestTier: 'B',
      firstReportedAt: now,
      itemCount: titles.length,
      sourceCount: 1,
      lastItemAt: now,
    })
    .returning({ id: schema.events.id });
  const rows = await handle.db
    .insert(schema.items)
    .values(
      titles.map((title, index) => ({
        sourceId: src,
        externalId: `${title}-${index}`,
        url: `https://example.com/${title}-${index}`,
        title,
        titleZh: title,
        stage: 'done' as const,
        itemDomains: ['game' as const],
        importance: 60,
        reportAt: new Date(now.getTime() + index * 60_000),
        isOfficial: false,
        eventId: event!.id,
        clusteredAt: now,
      })),
    )
    .returning({ id: schema.items.id });
  return { eventId: event!.id, itemIds: rows.map((row) => row.id) };
}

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
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.trendAnalyses}, ${schema.eventTopics}, ${schema.topics}, ${schema.agentActions}, ${schema.agentRuns}, ${schema.dailyBriefs}, ${schema.events}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources} restart identity cascade`,
  );
  await syncSeedSources(handle.db, [
    seed('news', { kind: 'rss', url: 'https://news.test/rss' }),
    seed('adapter', {
      kind: 'code',
      adapter: 'hkex-announcements',
      params: { stockCodes: ['00700'] },
    }),
  ]);
});

describe('source apply', () => {
  const next: SourceConfig = { kind: 'rss', url: 'https://news.test/feed.xml' };

  it('试抓失败时不生效', async () => {
    const deps = commandDeps(async () => {
      throw Object.assign(new Error('HTTP 404'), { kind: 'http' });
    });
    await expect(sourceApply(deps, 'news', next, '换地址')).rejects.toBeInstanceOf(CommandError);
    const configs = await handle.db.select().from(schema.sourceConfigs);
    expect(configs).toHaveLength(2);
  });

  it('试抓通过后生成 agent 版本、重置失败计数并留痕', async () => {
    const id = await sourceId('news');
    await handle.db
      .update(schema.sources)
      .set({ health: 'broken', consecutiveFailures: 5 })
      .where(eq(schema.sources.id, id));
    const output = await sourceApply(
      commandDeps(async () => [item('新文章')]),
      'news',
      next,
      '站点换了 feed 地址',
    );
    expect(output).toContain('已生效');
    const source = await findSourceBySlug(handle.db, 'news');
    expect(source).toMatchObject({ health: 'pending', consecutiveFailures: 0, nextFetchAt: null });
    const [config] = await handle.db
      .select()
      .from(schema.sourceConfigs)
      .where(eq(schema.sourceConfigs.id, source!.currentConfigId!));
    expect(config).toMatchObject({ author: 'agent', spec: next, version: 2 });
    const actions = await handle.db.select().from(schema.agentActions);
    expect(actions).toMatchObject([{ action: 'source.apply', subject: 'news' }]);
  });
});

describe('events 合并、拆分、移出', () => {
  const deps = () => commandDeps(async () => []);

  it('合并后被并入的事件消失，条目归到保留的事件', async () => {
    const a = await addEvent(['甲', '乙']);
    const b = await addEvent(['丙']);
    await eventsMerge(deps(), a.eventId, b.eventId, '同一件事');
    expect(await getEventDetail(handle.db, b.eventId)).toBeUndefined();
    const merged = await getEventDetail(handle.db, a.eventId);
    expect(merged?.event.itemCount).toBe(3);
  });

  it('拆分出新事件，原事件重算；不能拆光', async () => {
    const a = await addEvent(['甲', '乙', '丙']);
    const output = await eventsSplit(deps(), a.eventId, [a.itemIds[2]!], '不是一件事');
    expect(output).toContain('新事件');
    expect((await getEventDetail(handle.db, a.eventId))?.event.itemCount).toBe(2);
    await expect(eventsSplit(deps(), a.eventId, a.itemIds.slice(0, 2), '全拆')).rejects.toThrow(
      '全部条目',
    );
  });

  it('移出最后一个条目时事件被删除', async () => {
    const a = await addEvent(['甲']);
    await eventsDetach(deps(), a.itemIds[0]!, '与 AI 和游戏无关');
    expect(await getEventDetail(handle.db, a.eventId)).toBeUndefined();
    await expect(eventsDetach(deps(), a.itemIds[0]!, '再来一次')).rejects.toBeInstanceOf(
      CommandError,
    );
  });
});

describe('items requeue-failed', () => {
  type ItemState = Pick<
    typeof schema.items.$inferInsert,
    'stage' | 'failedStage' | 'stageError' | 'stageAttempts'
  >;

  async function addItem(title: string, state: ItemState): Promise<number> {
    const [row] = await handle.db
      .insert(schema.items)
      .values({
        sourceId: await sourceId('news'),
        externalId: title,
        url: `https://example.com/${title}`,
        title,
        queuedAt: now,
        ...state,
      })
      .returning({ id: schema.items.id });
    return row!.id;
  }

  const failedAt = (failedStage: 'enrich' | 'embed', stageError: string): ItemState => ({
    stage: 'failed',
    failedStage,
    stageError,
    stageAttempts: 3,
  });

  async function states() {
    const rows = await handle.db
      .select({
        title: schema.items.title,
        stage: schema.items.stage,
        failedStage: schema.items.failedStage,
        attempts: schema.items.stageAttempts,
      })
      .from(schema.items);
    return Object.fromEntries(rows.map(({ title, ...state }) => [title, state]));
  }

  it('只把网关故障造成的失败放回失败的阶段；不带 apply 时不改数据', async () => {
    const analyze504 = await addItem(
      '分析时网关 504',
      failedAt('enrich', 'LLM 网关故障：504 openai_error'),
    );
    await addItem('向量化超时', failedAt('embed', 'LLM 网关故障：Request timed out.'));
    const limited = await addItem(
      '发现满一天后仍被限流',
      failedAt('enrich', 'LLM 网关故障：429 rate limited'),
    );
    await addItem('模型输出不合格', failedAt('enrich', 'Colon expected at position 413'));
    await addItem('请求内容被拒', failedAt('enrich', '400 Content Exists Risk'));
    await addItem('处理完的', { stage: 'done' });
    await addItem('等网关恢复的', {
      stage: 'enrich',
      stageError: 'LLM 网关故障：504 openai_error',
    });
    const deps = commandDeps(async () => []);
    const before = await states();

    const preview = await itemsRequeueFailed(deps, { apply: false });
    expect(preview).toContain('标为失败的条目共 5 个，其中 3 个是 LLM 网关故障造成的');
    expect(preview).toContain('待分析与翻译 2 个，待向量化 1 个');
    expect(preview).toContain('其余 2 个失败的条目不是网关故障造成的，不动');
    expect(await states()).toEqual(before);
    await expect(itemsRequeueFailed(deps, { apply: true })).rejects.toBeInstanceOf(CommandError);
    expect(await states()).toEqual(before);

    const output = await itemsRequeueFailed(deps, { apply: true, note: '11-18 网关 504 了一小时' });
    expect(output).toContain('已把 3 个条目放回处理流程：待分析与翻译 2 个，待向量化 1 个');
    const requeued = { failedStage: null, attempts: 0 };
    expect(await states()).toEqual({
      ...before,
      '分析时网关 504': { stage: 'enrich', ...requeued },
      向量化超时: { stage: 'embed', ...requeued },
      发现满一天后仍被限流: { stage: 'enrich', ...requeued },
    });
    expect(new Set(await claimItemsForStage(handle.db, 'enrich', 10, now))).toEqual(
      new Set([analyze504, limited]),
    );
    expect(await handle.db.select().from(schema.agentActions)).toMatchObject([
      { action: 'items.requeue-failed', subject: '3 个条目', note: '11-18 网关 504 了一小时' },
    ]);
  });

  it('没有网关故障造成的失败时什么都不做', async () => {
    await addItem('模型输出不合格', failedAt('enrich', 'Colon expected at position 413'));
    const deps = commandDeps(async () => []);
    const output = await itemsRequeueFailed(deps, { apply: true, note: '试一下' });
    expect(output).toContain('不用放回');
    expect(await handle.db.select().from(schema.agentActions)).toEqual([]);
  });
});

describe('runner', () => {
  function fakeWorkspace(overrides: Partial<CodeWorkspace> = {}): CodeWorkspace {
    return {
      create: vi.fn(async () => '/tmp/worktree'),
      hasChanges: vi.fn(async () => true),
      verify: vi.fn(async () => ({ ok: true, log: '通过' })),
      commit: vi.fn(async () => {}),
      merge: vi.fn(async () => 'merged' as const),
      deploy: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      ...overrides,
    };
  }

  function runnerDeps(executor: Executor['execute'], workspace = fakeWorkspace()): RunnerDeps {
    return {
      db: handle.db,
      logger,
      repoRoot: '/repo',
      executor: { name: 'fake', execute: executor },
      workspace,
      refetch: vi.fn(async () => {}),
      now: () => now,
    };
  }

  it('配置信源：agent 生效新配置后立即重抓，记录结果', async () => {
    let seen: { cwd: string; empty: boolean; prompt: string } | undefined;
    const deps = runnerDeps(async (input) => {
      seen = {
        cwd: input.cwd,
        empty: (await readdir(input.cwd)).length === 0,
        prompt: input.prompt,
      };
      await sourceApply(
        commandDeps(async () => [item('新文章')], Number(input.env.SHEEPFOLD_AGENT_RUN_ID)),
        'news',
        { kind: 'rss', url: 'https://news.test/feed.xml' },
        '换地址',
      );
      return {
        lastMessage: '{"outcome": "fixed", "summary": "feed 地址变了"}',
        log: '$ bin/sheepfold source apply',
        tokens: 1234,
        exitCode: 0,
        timedOut: false,
      };
    });
    const runId = await runAgentTask(deps, { kind: 'repair_source', slug: 'news' });
    const detail = await getAgentRun(handle.db, runId);
    expect(detail?.run).toMatchObject({
      kind: 'repair_source',
      subject: 'news',
      status: 'succeeded',
      outcome: 'fixed',
      tokens: 1234,
    });
    expect(detail?.actions).toHaveLength(1);
    expect(deps.refetch).toHaveBeenCalledWith(await sourceId('news'));
    expect(seen?.cwd).not.toBe('/repo');
    expect(seen?.empty).toBe(true);
    expect(seen?.prompt).toContain('`/repo/bin/sheepfold source show news`');
    await expect(readdir(seen!.cwd)).rejects.toThrow();
  });

  it('代码信源：校验通过后提交、合并、重建；主仓库有改动时留在分支', async () => {
    const report = async () => ({
      lastMessage: '{"outcome": "fixed", "summary": "接口字段改名"}',
      log: '',
      tokens: null,
      exitCode: 0,
      timedOut: false,
    });
    const merged = runnerDeps(report);
    const first = await getAgentRun(
      handle.db,
      await runAgentTask(merged, { kind: 'repair_source', slug: 'adapter' }),
    );
    expect(first?.run.outcome).toBe('fixed');
    expect(merged.workspace.deploy).toHaveBeenCalled();
    expect(merged.workspace.remove).toHaveBeenCalledWith(
      '/tmp/worktree',
      expect.any(String),
      false,
    );

    const dirty = runnerDeps(
      report,
      fakeWorkspace({ merge: vi.fn(async () => 'main_dirty' as const) }),
    );
    const second = await getAgentRun(
      handle.db,
      await runAgentTask(dirty, { kind: 'repair_source', slug: 'adapter' }),
    );
    expect(second?.run.outcome).toBe('needs_merge');
    expect(second?.run.branch).toMatch(/^agent\/repair-adapter-/);
    expect(dirty.workspace.deploy).not.toHaveBeenCalled();
    expect(dirty.workspace.remove).toHaveBeenCalledWith('/tmp/worktree', expect.any(String), true);
  });

  it('执行记录里混进二进制输出（含 NUL）时照常保存结果', async () => {
    const deps = runnerDeps(async () => ({
      lastMessage: '{"outcome": "reviewed", "summary": "巡检完成"}',
      log: '$ curl -i https://example.com\ncontent-encoding: gzip\n\u001f\u008b\b\u0000\u0000正文',
      tokens: null,
      exitCode: 0,
      timedOut: false,
    }));
    const run = await getAgentRun(handle.db, await runAgentTask(deps, { kind: 'review_events' }));
    expect(run?.run).toMatchObject({ status: 'succeeded', outcome: 'reviewed' });
    expect(run?.run.log).toContain('content-encoding: gzip');
    expect(run?.run.log).not.toContain('\u0000');
  });

  it('agent 没有结果时记为失败，到点被结束的写明时限', async () => {
    const failed = async (timedOut: boolean) => {
      const deps = runnerDeps(async () => ({
        lastMessage: '',
        log: '',
        tokens: null,
        exitCode: timedOut ? 0 : 1,
        timedOut,
      }));
      return getAgentRun(handle.db, await runAgentTask(deps, { kind: 'review_events' }));
    };
    const crashed = await failed(false);
    expect(crashed?.run).toMatchObject({ status: 'failed' });
    expect(crashed?.run.error).toContain('没有给出结果');
    const timedOut = await failed(true);
    expect(timedOut?.run.error).toContain(
      `跑满 ${AGENT_TIMEOUT_MINUTES.review_events} 分钟时限被结束`,
    );
  });
});

describe('parseReport', () => {
  it('从夹杂文字的消息里取出 JSON，取不到时保留原文', () => {
    expect(parseReport('完成。\n{"outcome": "reviewed", "summary": "合并 2 次"}')).toEqual({
      outcome: 'reviewed',
      summary: '合并 2 次',
    });
    expect(parseReport('我修好了')).toEqual({ outcome: 'unknown', summary: '我修好了' });
  });
});

describe('话题与趋势解读', () => {
  const deps = () => commandDeps(async () => []);

  it('新建话题校验名称、范围和领域，同名不能重复建；合并后留痕', async () => {
    await expect(
      topicsCreate(deps(), { name: 'AI', description: '太短', domains: 'ai' }, '试试'),
    ).rejects.toBeInstanceOf(CommandError);
    await expect(
      topicsCreate(
        deps(),
        { name: 'AI 视频生成', description: '文生视频、图生视频模型与产品', domains: 'finance' },
        '试试',
      ),
    ).rejects.toThrow('--domains');
    const input = {
      name: 'AI 视频生成',
      description: '文生视频、图生视频模型与产品',
      domains: 'ai',
    };
    await topicsCreate(deps(), input, '近期多个视频模型发布');
    await expect(topicsCreate(deps(), input, '重复')).rejects.toThrow('同名');
    await topicsCreate(deps(), { ...input, name: '视频生成模型' }, '重复建了一个');
    await topicsMerge(deps(), 1, 2, '与 #1 重复');
    const actions = await handle.db.select().from(schema.agentActions);
    expect(actions.map((a) => a.action)).toEqual([
      'topics.create',
      'topics.create',
      'topics.merge',
    ]);
  });

  it('趋势解读要求正文足够长，同一周重复保存会覆盖', async () => {
    await topicsCreate(
      deps(),
      { name: 'AI 视频生成', description: '文生视频、图生视频模型与产品', domains: 'ai' },
      '建话题',
    );
    const save = (content: string) =>
      trendsSave(
        deps(),
        { topicId: 1, weekStart: '2026-10-19', title: '视频模型进入竞速期', content },
        '一句话',
      );
    await expect(save('太短')).rejects.toThrow('至少 300 字');
    await save('一'.repeat(400));
    await save('二'.repeat(400));
    const rows = await handle.db.select().from(schema.trendAnalyses);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.content.startsWith('二')).toBe(true);
  });

  it('每周挑上周讨论度最高、事件足够多、还没写过的话题', async () => {
    await topicsCreate(
      deps(),
      { name: 'AI 视频生成', description: '文生视频、图生视频模型与产品', domains: 'ai' },
      '建话题',
    );
    const { itemIds } = await addEvent(['甲', '乙', '丙']);
    const [first] = await handle.db.select({ id: schema.events.id }).from(schema.events);
    await topicsAssign(deps(), 1, [first!.id], '归入');
    await handle.db.execute(
      sql`update ${schema.items} set report_at = '2026-10-20T04:00:00Z' where id = any(${sql.raw(`array[${itemIds.join(',')}]`)})`,
    );
    await handle.db.execute(
      sql`update ${schema.items} set report_at = report_at + (id - ${itemIds[0]!}) * interval '1 day' where id = any(${sql.raw(`array[${itemIds.join(',')}]`)})`,
    );
    expect(await selectTrendTopics(handle.db, '2026-10-26')).toEqual([
      { topicId: 1, weekStart: '2026-10-19' },
    ]);
    await trendsSave(
      deps(),
      { topicId: 1, weekStart: '2026-10-19', title: '标题', content: '字'.repeat(400) },
      '已写',
    );
    expect(await selectTrendTopics(handle.db, '2026-10-26')).toEqual([]);
  });
});

describe('Agent 记录', () => {
  it('每次运行的改动数按运行统计', async () => {
    const run = () =>
      startAgentRun(handle.db, {
        kind: 'review_events',
        subject: null,
        executor: 'fake',
        model: 'm',
        startedAt: now,
      });
    const first = await run();
    const second = await run();
    for (const subject of ['#1', '#2']) {
      await recordAgentAction(handle.db, {
        runId: second,
        action: 'events.merge',
        subject,
        detail: {},
        note: null,
      });
    }
    const { rows } = await listAgentRuns(handle.db, { limit: 10, offset: 0 });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.actions]))).toEqual({
      [first]: 0,
      [second]: 2,
    });
  });
});

describe('自动修复的候选', () => {
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  const failedAt = async (slug: string, hours: number) =>
    handle.db.insert(schema.fetchRuns).values({
      sourceId: await sourceId(slug),
      trigger: 'schedule',
      status: 'failed',
      startedAt: hoursAgo(hours),
    });

  it('只挑 agent 能修的失效信源，跳过公众号和 X 时间线', async () => {
    await syncSeedSources(handle.db, [
      seed('wx', { kind: 'wechat', feedId: 'MP_WXS_1' }),
      seed('x-following', { kind: 'rsshub', route: '/twitter/home_latest' }),
    ]);
    await handle.db.update(schema.sources).set({ health: 'broken' });
    await failedAt('wx', 30);
    await failedAt('x-following', 30);
    await failedAt('adapter', 30);
    await failedAt('news', 30);
    expect((await listSourcesNeedingRepair(handle.db, now)).sort()).toEqual(['adapter', 'news']);
  });

  it('连续抓不到满一天才修，中间成功过就从那以后重新算', async () => {
    await handle.db.update(schema.sources).set({ health: 'broken' });
    await failedAt('news', 23);
    await failedAt('adapter', 30);
    expect(await listSourcesNeedingRepair(handle.db, now)).toEqual(['adapter']);

    await handle.db.update(schema.sources).set({ lastSucceededAt: hoursAgo(20) });
    await failedAt('adapter', 2);
    expect(await listSourcesNeedingRepair(handle.db, now)).toEqual([]);
  });
});

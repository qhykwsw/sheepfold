import {
  completeFetchRun,
  createDb,
  linkGameMentions,
  listIndieGames,
  requireEnv,
  schema,
  startFetchRun,
  syncSeedSources,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import {
  createMajorStudioMatcher,
  MajorStudiosConfig,
  type GameSignalResult,
  type SourceSeed,
} from '@sheepfold/domain';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameDeps } from '../src/game-deps';
import { evalMentionLabels, parseMentionLabels } from '../src/game-eval';
import { applyGameRerun, formatRerun, planGameRerun } from '../src/game-rerun';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const now = new Date('2026-11-20T12:00:00Z');

const studios = createMajorStudioMatcher(
  MajorStudiosConfig.parse({
    studios: [
      {
        slug: 'tencent',
        name: '腾讯',
        names: ['Tencent'],
        fiscalYear: '2025',
        revenue: '7517.66 亿元人民币',
        revenueUsd: 105,
        source: 'https://example.com/tencent',
      },
    ],
  }),
);

const llm = {
  judgeGame: vi.fn(async (game: { name: string }) => ({
    type: 'game' as const,
    developers: [],
    publishers: game.name.startsWith('Tencent') ? ['Tencent'] : ['Indie Pub'],
    idle: false,
    released: null,
    reason: '测试',
  })),
  writeGameBlurb: vi.fn(async () => '重写的原因'),
  pickMainGames: vi.fn(
    async (
      _itemId: number,
      input: { summary: string | null; games: readonly { name: string }[] },
    ) => input.games.flatMap((g, i) => (input.summary?.includes(`主角：${g.name}。`) ? [i] : [])),
  ),
  matchGameEntry: vi.fn(async () => null),
};

const steam = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.pathname.includes('SearchSuggestions')) return Response.json({ response: {} });
  return new Response('not found', { status: 404 });
});

const deps: GameDeps = {
  db: undefined as never,
  logger: pino({ level: 'silent' }),
  ctx: { rsshubBaseUrl: 'http://rsshub.test', fetch: steam as unknown as typeof fetch },
  llm,
  studios,
  now: () => now,
};

const seed = (slug: string): SourceSeed => ({
  slug,
  name: slug,
  type: 'media',
  domains: [],
  tier: 'B',
  language: 'zh',
  intervalMinutes: 60,
  enabled: true,
  config: { kind: 'rss', url: `https://${slug}.test/rss` },
});

async function addItem(slug: string, title: string, summaryZh: string | null = null) {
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
  const externalId = `${slug}-${Math.random()}`;
  await completeFetchRun(handle.db, {
    runId,
    sourceId: source!.id,
    finishedAt: now,
    fetched: [
      {
        externalId,
        url: `https://${slug}.test/${externalId}`,
        title,
        summary: null,
        content: null,
        author: null,
        publishedAt: new Date(now.getTime() - 3_600_000),
        raw: {},
      },
    ],
  });
  const [row] = await handle.db
    .update(schema.items)
    .set({ summaryZh })
    .where(eq(schema.items.externalId, externalId))
    .returning({ id: schema.items.id });
  return row!.id;
}

const media = (value: number): GameSignalResult[] => [
  { signal: 'media', value, multiple: value / 3, qualified: value >= 3 },
];

async function listedGame(values: Partial<typeof schema.games.$inferInsert> & { name: string }) {
  const [row] = await handle.db
    .insert(schema.games)
    .values({
      kind: 'indie',
      listed: true,
      buzz: 1,
      signals: media(3),
      firstListedAt: now,
      lastListedAt: now,
      nameKeys: [
        values.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
        ...(values.nameKeys ?? []),
      ],
      ...values,
    })
    .returning();
  return row!;
}

async function legacyMention(gameId: number, itemId: number) {
  await handle.db.insert(schema.gameMentions).values({ gameId, itemId });
}

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
  deps.db = handle.db;
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.games}, ${schema.items}, ${schema.fetchRuns}, ${schema.sourceConfigs}, ${schema.sources}, ${schema.steamApps} restart identity cascade`,
  );
  await syncSeedSources(handle.db, ['m1', 'm2', 'm3', 'm4'].map(seed));
  vi.clearAllMocks();
});

describe('games rerun', () => {
  it('合并同一款游戏的两行、按新规则重新计媒体数和分类，列出从独立游戏榜上拿掉的', async () => {
    const dinghai = await listedGame({
      name: 'Dinghai: The Ocean Pillar',
      nameZh: '定海',
      steamAppId: 4542740,
      steamCheckedAt: now,
      developers: ['Studio Dinghai'],
      nameKeys: ['定海'],
    });
    const nameOnly = await listedGame({ name: '定海', kind: null, listed: false });
    for (const slug of ['m1', 'm2', 'm3', 'm4']) {
      await legacyMention(nameOnly.id, await addItem(slug, `《定海》官宣定档 ${slug}`));
    }
    await handle.db
      .insert(schema.gameSamples)
      .values({ gameId: nameOnly.id, metric: 'bilibili', sampledAt: now, value: 10 });

    const tencent = await listedGame({ name: 'Tencent Mystery' });
    for (const slug of ['m1', 'm2', 'm3']) {
      await legacyMention(tencent.id, await addItem(slug, `Tencent Mystery 实机 ${slug}`));
    }

    const faded = await listedGame({ name: 'Faded Indie', signals: media(4) });
    for (const slug of ['m1', 'm2', 'm3', 'm4']) {
      await legacyMention(faded.id, await addItem(slug, '本周新游盘点', '主角：别的游戏。'));
    }

    const plan = await planGameRerun(deps);
    expect(plan.merges.map((m) => [m.drop.id, m.keep.id])).toEqual([[nameOnly.id, dinghai.id]]);
    const dry = await formatRerun(deps, plan, false);
    expect(dry).toContain(`#${nameOnly.id}「定海」 并入 #${dinghai.id}「定海」（名字相同）`);
    expect(dry).toContain(`#${tencent.id}「Tencent Mystery」：分到大厂游戏（发行商属于腾讯）`);
    expect(dry).toContain(`#${faded.id}「Faded Indie」：不再达标（媒体 4 → 0 家）`);
    expect(dry).toContain('没有写库');
    expect((await handle.db.select().from(schema.games)).length).toBe(4);

    await applyGameRerun(deps, plan);
    const games = await handle.db.select().from(schema.games).orderBy(schema.games.id);
    expect(games.map((g) => [g.name, g.kind, g.listed])).toEqual([
      ['Dinghai: The Ocean Pillar', 'indie', true],
      ['Tencent Mystery', 'major', false],
      ['Faded Indie', 'indie', false],
    ]);
    expect(games.find((g) => g.name === 'Faded Indie')!.lastListedAt).toBeNull();
    expect(games.find((g) => g.name === 'Dinghai: The Ocean Pillar')!.lastListedAt).not.toBeNull();
    const mentions = await handle.db
      .select()
      .from(schema.gameMentions)
      .where(eq(schema.gameMentions.gameId, dinghai.id));
    expect(mentions.map((m) => m.counted)).toEqual([true, true, true, true]);
    expect(
      await handle.db
        .select()
        .from(schema.gameSamples)
        .where(eq(schema.gameSamples.gameId, dinghai.id)),
    ).toHaveLength(1);
    expect((await listIndieGames(handle.db, now)).current.map((g) => g.name)).toEqual([
      'Dinghai: The Ocean Pillar',
    ]);
    expect(games[0]!.blurb).toBe('重写的原因');
    expect(await formatRerun(deps, plan, true)).toContain('已写入');
  });
});

describe('games eval-mentions', () => {
  it('重新分析标注过的条目，按计数规则和人工标注比准确率、召回率', async () => {
    const game = await listedGame({ name: 'Needle Game', nameZh: '大海捞针' });
    const other = await listedGame({ name: 'Other Game' });
    const named = await addItem('m1', '《大海捞针》Demo 上线');
    const roundup = await addItem('m2', '本周新游', '主角：Needle Game。');
    const passing = await addItem('m3', '本周新游二', '主角：Other Game。');
    await linkGameMentions(handle.db, named, [
      { name: 'Needle Game', nameZh: '大海捞针', steamAppId: null, main: true },
    ]);
    for (const itemId of [roundup, passing]) {
      await legacyMention(game.id, itemId);
      await legacyMention(other.id, itemId);
    }
    const labels = parseMentionLabels(
      [
        { item_id: named, game_id: game.id, label: 'main' },
        { item_id: roundup, game_id: game.id, label: 'main' },
        { item_id: passing, game_id: game.id, label: 'main', title: '本周新游二' },
        { item_id: passing, game_id: other.id, label: 'mentioned', title: '本周新游二' },
      ]
        .map((row) => JSON.stringify(row))
        .join('\n'),
    );

    const analyzeItem = vi.fn(async (input: { itemId: number }) => ({
      language: 'zh',
      titleZh: '标题',
      summaryZh: '主角：Needle Game。',
      keyPoints: [],
      domains: ['game'],
      importance: 50,
      importanceReason: '',
      games:
        input.itemId === named
          ? [{ name: 'Needle Game', nameZh: '大海捞针', steamAppId: null, main: true }]
          : [
              { name: 'Needle Game', nameZh: null, steamAppId: null, main: true },
              { name: 'Brand New Game', nameZh: null, steamAppId: null, main: false },
            ],
    }));
    const fresh = await evalMentionLabels({ db: handle.db, llm: { ...llm, analyzeItem } }, labels);
    expect(analyzeItem).toHaveBeenCalledTimes(3);
    expect(fresh).toContain('准确率 100.0%（计数的 3 对里 3 对是主角），召回率 100.0%');
    expect(fresh).toContain('可以上线');
    expect(fresh).toContain('重新分析时没认出这款游戏：1 对，其中主角 0 对');
  });
});

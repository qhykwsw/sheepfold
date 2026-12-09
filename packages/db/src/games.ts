import {
  type ColumnGameKind,
  dayRange,
  GAME_RECENT_DAYS,
  GAME_WINDOW_DAYS,
  type GameEvaluation,
  type GameKind,
  type GameMention,
  type GameMetric,
  gameNameKey,
  gameNameKeys,
  type GameObservations,
  type GameStatus,
  mediaOutlet,
  NOT_A_GAME_PREFIX,
  shanghaiDay,
} from '@sheepfold/domain';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Executor } from './client';
import {
  gameCoverFiles,
  gameMentions,
  gameSamples,
  games,
  items,
  sources,
  steamApps,
} from './schema';

/** 认游戏、合并游戏时串行执行，避免并发处理的条目把同一款游戏建两次 */
const GAMES_LOCK = 7_302_401;
const SAMPLING_DAYS = 14;
const STEAM_RECHECK_DAYS = 3;
const DAY_MS = 86_400_000;
const COLUMN_KINDS: ColumnGameKind[] = ['indie', 'major'];

export interface SteamGameInfo {
  appId: number;
  name: string;
  nameZh: string | null;
  demoAppIds: number[];
  developers: string[];
  publishers: string[];
  genres: string[];
  status: GameStatus;
  releaseDate: string | null;
  releasedOn: string | null;
  imageUrl: string | null;
  description: string | null;
}

function mergeAliases(
  row: { name: string; nameZh: string | null; aliases: readonly string[] },
  incoming: readonly (string | null | undefined)[],
) {
  const own = new Set(gameNameKeys(row.name, row.nameZh));
  const aliases = [...row.aliases].filter((alias) => !own.has(gameNameKey(alias)));
  const known = new Set(gameNameKeys(...aliases));
  for (const name of incoming) {
    const key = name ? gameNameKey(name) : '';
    if (!name || !key || own.has(key) || known.has(key)) continue;
    aliases.push(name.trim());
    known.add(key);
  }
  return { aliases, nameKeys: gameNameKeys(row.name, row.nameZh, ...aliases) };
}

async function lockGames(tx: Executor) {
  await tx.execute(sql`select pg_advisory_xact_lock(${GAMES_LOCK})`);
}

async function findByAppId(tx: Executor, appId: number) {
  const [row] = await tx
    .select()
    .from(games)
    .where(or(eq(games.steamAppId, appId), sql`${appId} = any(${games.demoAppIds})`))
    .limit(1);
  return row;
}

async function findByName(tx: Executor, keys: string[]) {
  if (keys.length === 0) return undefined;
  const [row] = await tx
    .select()
    .from(games)
    .where(arrayOverlaps(games.nameKeys, keys))
    .orderBy(sql`${games.steamAppId} is null`, games.id)
    .limit(1);
  return row;
}

export async function findGame(
  db: Executor,
  mention: { name: string; nameZh: string | null; steamAppId: number | null },
) {
  return (
    (mention.steamAppId ? await findByAppId(db, mention.steamAppId) : undefined) ??
    (await findByName(db, gameNameKeys(mention.name, mention.nameZh)))
  );
}

async function mergeInto(tx: Executor, fromId: number, intoId: number) {
  await tx.execute(
    sql`insert into ${gameMentions} (game_id, item_id, main, counted, checked_at, created_at)
        select ${intoId}, item_id, main, counted, checked_at, created_at
        from ${gameMentions} where game_id = ${fromId}
        on conflict do nothing`,
  );
  await tx.execute(
    sql`insert into ${gameSamples} (game_id, metric, sampled_at, value)
        select ${intoId}, metric, sampled_at, value from ${gameSamples} where game_id = ${fromId}
        on conflict do nothing`,
  );
  const [from] = await tx.select().from(games).where(eq(games.id, fromId));
  const [into] = await tx.select().from(games).where(eq(games.id, intoId));
  if (from && into) {
    await tx
      .update(games)
      .set({
        ...mergeAliases(into, [from.name, from.nameZh, ...from.aliases]),
        firstListedAt: earliest(into.firstListedAt, from.firstListedAt),
        lastListedAt: latest(into.lastListedAt, from.lastListedAt),
        createdAt: earliest(into.createdAt, from.createdAt)!,
      })
      .where(eq(games.id, intoId));
  }
  await tx.delete(games).where(eq(games.id, fromId));
}

export async function mergeGames(db: Database, fromId: number, intoId: number) {
  if (fromId === intoId) return;
  await db.transaction(async (tx) => {
    await lockGames(tx);
    await mergeInto(tx, fromId, intoId);
  });
}

const earliest = (a: Date | null, b: Date | null) => (a && b ? (a < b ? a : b) : (a ?? b));
const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));

function steamFields(info: SteamGameInfo, now: Date) {
  return {
    steamAppId: info.appId,
    demoAppIds: info.demoAppIds,
    name: info.name,
    nameZh: info.nameZh,
    developers: info.developers,
    publishers: info.publishers,
    genres: info.genres,
    status: info.status,
    releaseDate: info.releaseDate,
    releasedOn: info.releasedOn,
    ...(info.imageUrl ? { imageUrl: info.imageUrl, imageSource: 'steam' as const } : {}),
    description: info.description,
    steamCheckedAt: now,
  };
}

export async function saveSteamGame(
  db: Database,
  info: SteamGameInfo,
  now: Date,
  options: { gameId?: number; seenOnSteam?: boolean } = {},
): Promise<{ id: number; kind: GameKind | null }> {
  return db.transaction(async (tx) => {
    await lockGames(tx);
    const byAppId = await findByAppId(tx, info.appId);
    let target = byAppId;
    if (options.gameId !== undefined) {
      const [own] = await tx.select().from(games).where(eq(games.id, options.gameId));
      if (byAppId && own && byAppId.id !== own.id) await mergeInto(tx, own.id, byAppId.id);
      else target = own ?? byAppId;
    }
    target ??= await findByName(tx, gameNameKeys(info.name, info.nameZh)).then((row) =>
      row && row.steamAppId === null ? row : undefined,
    );
    const seen = options.seenOnSteam ? { lastSeenOnSteamAt: now } : {};
    if (target) {
      const [current] = await tx.select().from(games).where(eq(games.id, target.id));
      const fields = steamFields(info, now);
      const [row] = await tx
        .update(games)
        .set({
          ...fields,
          ...mergeAliases(
            { name: info.name, nameZh: info.nameZh, aliases: current?.aliases ?? [] },
            [current?.name, current?.nameZh],
          ),
          ...seen,
        })
        .where(eq(games.id, target.id))
        .returning({ id: games.id, kind: games.kind });
      if (info.imageUrl) await tx.delete(gameCoverFiles).where(eq(gameCoverFiles.gameId, row!.id));
      return row!;
    }
    const [row] = await tx
      .insert(games)
      .values({
        ...steamFields(info, now),
        nameKeys: gameNameKeys(info.name, info.nameZh),
        ...seen,
      })
      .returning({ id: games.id, kind: games.kind });
    return row!;
  });
}

export async function touchSteamApps(db: Database, appIds: number[], now: Date): Promise<number[]> {
  if (appIds.length === 0) return [];
  const known = await db
    .update(games)
    .set({ lastSeenOnSteamAt: now })
    .where(
      or(
        inArray(games.steamAppId, appIds),
        sql`${games.demoAppIds} && ${sql.raw(`'{${appIds.join(',')}}'::int[]`)}`,
      ),
    )
    .returning({ steamAppId: games.steamAppId, demoAppIds: games.demoAppIds });
  const seen = new Set(known.flatMap((row) => [row.steamAppId, ...row.demoAppIds]));
  return appIds.filter((id) => !seen.has(id));
}

export async function linkGameMentions(
  db: Database,
  itemId: number,
  mentions: readonly GameMention[],
): Promise<number[]> {
  const ids: number[] = [];
  for (const mention of mentions) {
    const id = await db.transaction(async (tx) => {
      await lockGames(tx);
      const byAppId = mention.steamAppId ? await findByAppId(tx, mention.steamAppId) : undefined;
      const byName = byAppId
        ? undefined
        : await findByName(tx, gameNameKeys(mention.name, mention.nameZh));
      const found =
        byAppId ??
        (byName && (mention.steamAppId === null || byName.steamAppId === null)
          ? byName
          : undefined);
      let gameId: number;
      if (found) {
        gameId = found.id;
        const merged = mergeAliases(found, [mention.name, mention.nameZh]);
        const appId =
          found.steamAppId === null && mention.steamAppId
            ? { steamAppId: mention.steamAppId, steamCheckedAt: null }
            : {};
        if (merged.aliases.length !== found.aliases.length || 'steamAppId' in appId) {
          await tx
            .update(games)
            .set({ ...merged, ...appId })
            .where(eq(games.id, found.id));
        }
      } else {
        const { aliases } = mergeAliases({ name: mention.name, nameZh: null, aliases: [] }, [
          mention.nameZh,
        ]);
        const [row] = await tx
          .insert(games)
          .values({
            steamAppId: mention.steamAppId,
            name: mention.name,
            aliases,
            nameKeys: gameNameKeys(mention.name, ...aliases),
          })
          .returning({ id: games.id });
        gameId = row!.id;
      }
      await tx
        .insert(gameMentions)
        .values({ gameId, itemId, main: mention.main })
        .onConflictDoUpdate({
          target: [gameMentions.gameId, gameMentions.itemId],
          set: { main: mention.main, counted: null, checkedAt: null },
        });
      return gameId;
    });
    ids.push(id);
  }
  return ids;
}

export async function listKnownGames(db: Database) {
  return db
    .select({ name: games.name, nameZh: games.nameZh, aliases: games.aliases })
    .from(games)
    .where(
      or(isNull(games.judgeReason), sql`${games.judgeReason} not like ${`${NOT_A_GAME_PREFIX}%`}`),
    );
}

function recentlyOnSteam(now: Date) {
  const since = new Date(now.getTime() - SAMPLING_DAYS * DAY_MS);
  return and(
    isNotNull(games.steamAppId),
    or(gte(games.lastSeenOnSteamAt, since), gte(games.lastListedAt, since)),
  );
}

export async function listGamesToSample(db: Database, now: Date) {
  return db
    .select({ id: games.id, steamAppId: games.steamAppId, demoAppIds: games.demoAppIds })
    .from(games)
    .where(and(inArray(games.kind, COLUMN_KINDS), recentlyOnSteam(now)))
    .then((rows) => rows.map((row) => ({ ...row, steamAppId: row.steamAppId! })));
}

/** 关注数的接口限频，一天要分几批采完，每批接着上一批 */
export async function listGamesForFollowers(db: Database, now: Date) {
  const today = dayRange(shanghaiDay(now)).from;
  return db
    .select({ id: games.id, steamAppId: games.steamAppId })
    .from(games)
    .where(
      and(
        eq(games.kind, 'indie'),
        recentlyOnSteam(now),
        or(isNull(games.followersCheckedAt), lt(games.followersCheckedAt, today)),
      ),
    )
    .orderBy(sql`${games.followersCheckedAt} asc nulls first`, asc(games.id))
    .then((rows) => rows.map((row) => ({ ...row, steamAppId: row.steamAppId! })));
}

export async function saveFollowers(
  db: Database,
  gameId: number,
  checkedAt: Date,
  value: number | null,
) {
  await db.transaction(async (tx) => {
    if (value !== null) {
      await tx
        .insert(gameSamples)
        .values({ gameId, metric: 'followers', sampledAt: checkedAt, value })
        .onConflictDoNothing();
    }
    await tx.update(games).set({ followersCheckedAt: checkedAt }).where(eq(games.id, gameId));
  });
}

/** B 站有风控，范围不宜大，大厂游戏不搜 */
export async function listGamesForBilibili(db: Database, now: Date, limit: number) {
  const since = new Date(now.getTime() - SAMPLING_DAYS * DAY_MS);
  const yearAgo = new Date(now.getTime() - 365 * DAY_MS).toISOString().slice(0, 10);
  const windowStart = new Date(now.getTime() - GAME_WINDOW_DAYS * DAY_MS).toISOString();
  return db
    .select({ id: games.id, name: games.name, nameZh: games.nameZh, aliases: games.aliases })
    .from(games)
    .where(
      and(
        eq(games.kind, 'indie'),
        or(
          and(
            isNotNull(games.steamAppId),
            or(ne(games.status, 'released'), gte(games.releasedOn, yearAgo)),
            or(gte(games.lastSeenOnSteamAt, since), gte(games.lastListedAt, since)),
          ),
          and(
            isNull(games.steamAppId),
            sql`exists (select 1 from ${gameMentions} m join ${items} i on i.id = m.item_id where m.game_id = ${games.id} and i.discovered_at >= ${windowStart}::timestamptz)`,
          ),
        ),
      ),
    )
    .orderBy(desc(games.listed), desc(games.buzz))
    .limit(limit);
}

export async function countGamesNamedLike(db: Database, key: string, gameId: number) {
  if (!key) return 0;
  const pattern = `${key.replace(/[\\%_]/g, '\\$&')}%`;
  const [own] = await db
    .select({ steamAppId: games.steamAppId })
    .from(games)
    .where(eq(games.id, gameId));
  const result = await db.execute<{ n: string }>(sql`
    select
      (select count(*) from ${games} g
        where g.id <> ${gameId} and exists (select 1 from unnest(g.name_keys) k where k like ${pattern}))
      + (select count(*) from ${steamApps} a
        where a.removed_on is null and a.app_id is distinct from ${own?.steamAppId ?? null}::int
          and exists (select 1 from unnest(a.name_keys) k where k like ${pattern})) as n`);
  return Number(result.rows[0]?.n ?? 0);
}

export async function saveGameSamples(
  db: Database,
  metric: GameMetric,
  sampledAt: Date,
  rows: readonly { gameId: number; value: number }[],
) {
  if (rows.length === 0) return;
  await db
    .insert(gameSamples)
    .values(rows.map((row) => ({ ...row, metric, sampledAt })))
    .onConflictDoNothing();
}

export async function listGamesNeedingSteamInfo(db: Database, now: Date, limit: number) {
  const before = (days: number) =>
    lt(games.steamCheckedAt, new Date(now.getTime() - days * DAY_MS));
  return db
    .select({ id: games.id, steamAppId: games.steamAppId })
    .from(games)
    .where(
      and(
        isNotNull(games.steamAppId),
        or(
          isNull(games.steamCheckedAt),
          and(
            before(1),
            inArray(games.status, ['upcoming', 'demo']),
            or(
              eq(games.listed, true),
              gte(games.lastSeenOnSteamAt, new Date(now.getTime() - SAMPLING_DAYS * DAY_MS)),
            ),
          ),
          // 已发售的变得慢：每天重抓的话每次刷新都要打满上限
          and(before(STEAM_RECHECK_DAYS), eq(games.listed, true)),
        ),
      ),
    )
    .orderBy(desc(games.listed), games.id)
    .limit(limit)
    .then((rows) => rows.map((row) => ({ id: row.id, steamAppId: row.steamAppId! })));
}

export async function listGamesToSearchOnSteam(db: Database, ids: readonly number[], now: Date) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: games.id,
      name: games.name,
      nameZh: games.nameZh,
      aliases: games.aliases,
      createdAt: games.createdAt,
    })
    .from(games)
    .where(
      and(
        inArray(games.id, [...ids]),
        isNull(games.steamAppId),
        // 还没分类的也要找：分类要看商店信息里的开发商和发行商
        or(isNull(games.kind), inArray(games.kind, COLUMN_KINDS)),
        or(
          isNull(games.steamCheckedAt),
          lt(games.steamCheckedAt, new Date(now.getTime() - DAY_MS)),
        ),
      ),
    );
}

export async function markSteamChecked(db: Database, gameId: number, now: Date) {
  await db.update(games).set({ steamCheckedAt: now }).where(eq(games.id, gameId));
}

export async function listActiveGames(db: Database, now: Date) {
  const since = new Date(now.getTime() - GAME_WINDOW_DAYS * DAY_MS).toISOString();
  return db
    .select({
      id: games.id,
      steamAppId: games.steamAppId,
      kind: games.kind,
      isIdle: games.isIdle,
    })
    .from(games)
    .where(
      and(
        or(isNull(games.kind), inArray(games.kind, COLUMN_KINDS)),
        or(
          eq(games.listed, true),
          sql`exists (select 1 from ${gameSamples} s where s.game_id = ${games.id} and s.sampled_at >= ${since}::timestamptz)`,
          sql`exists (select 1 from ${gameMentions} m join ${items} i on i.id = m.item_id where m.game_id = ${games.id} and i.discovered_at >= ${since}::timestamptz)`,
        ),
      ),
    );
}

export async function gameObservations(
  db: Database,
  gameIds: readonly number[],
  now: Date,
): Promise<Map<number, GameObservations>> {
  type Collecting = { -readonly [K in keyof GameObservations]: GameObservations[K][number][] };
  const result = new Map<number, Collecting>(
    gameIds.map((id) => [id, { players: [], followers: [], bilibili: [], media: [] }]),
  );
  if (gameIds.length === 0) return result;
  const since = new Date(now.getTime() - GAME_WINDOW_DAYS * DAY_MS);
  const [samples, mentions] = await Promise.all([
    db
      .select()
      .from(gameSamples)
      .where(
        and(
          inArray(gameSamples.gameId, [...gameIds]),
          gte(gameSamples.sampledAt, new Date(since.getTime() - DAY_MS - 3_600_000)),
        ),
      ),
    db
      .select({
        gameId: gameMentions.gameId,
        sourceName: sources.name,
        publishedAt: items.publishedAt,
        discoveredAt: items.discoveredAt,
      })
      .from(gameMentions)
      .innerJoin(items, eq(items.id, gameMentions.itemId))
      .innerJoin(sources, eq(sources.id, items.sourceId))
      .where(
        and(
          inArray(gameMentions.gameId, [...gameIds]),
          eq(gameMentions.counted, true),
          gte(items.discoveredAt, since),
          eq(sources.type, 'media'),
        ),
      ),
  ]);
  for (const sample of samples) {
    const observations = result.get(sample.gameId)!;
    observations[sample.metric].push({ at: sample.sampledAt, value: sample.value });
  }
  for (const mention of mentions) {
    const observations = result.get(mention.gameId)!;
    observations.media.push({
      outlet: mediaOutlet(mention.sourceName),
      at: mention.publishedAt ?? mention.discoveredAt,
    });
  }
  return result;
}

export async function listGamesToJudge(db: Database, now: Date, limit: number) {
  return db
    .select({ id: games.id })
    .from(games)
    .where(
      and(
        isNull(games.kind),
        isNotNull(games.steamAppId),
        gte(games.lastSeenOnSteamAt, new Date(now.getTime() - SAMPLING_DAYS * DAY_MS)),
      ),
    )
    .orderBy(desc(games.lastSeenOnSteamAt))
    .limit(limit);
}

export async function getGameForJudging(db: Database, gameId: number) {
  const [row] = await db.select().from(games).where(eq(games.id, gameId));
  return row;
}

export interface GameKindUpdate {
  kind: GameKind;
  majorStudio: string | null;
  reason: string;
  idle?: boolean | undefined;
  developers?: string[] | undefined;
  publishers?: string[] | undefined;
  released?: string | null | undefined;
}

export async function saveGameKind(db: Database, gameId: number, update: GameKindUpdate) {
  await db
    .update(games)
    .set({
      kind: update.kind,
      majorStudio: update.majorStudio,
      judgeReason: update.reason,
      ...(update.idle === undefined ? {} : { isIdle: update.idle }),
      ...(update.developers ? { developers: update.developers } : {}),
      ...(update.publishers ? { publishers: update.publishers } : {}),
      ...(update.released
        ? {
            releaseDate: update.released,
            releasedOn: /^\d{4}-\d{2}-\d{2}$/.test(update.released) ? update.released : null,
          }
        : {}),
      listed: sql`case when ${games.kind} is distinct from ${update.kind} then false else ${games.listed} end`,
    })
    .where(eq(games.id, gameId));
}

export async function saveGameEvaluation(
  db: Database,
  gameId: number,
  evaluation: GameEvaluation,
  now: Date,
) {
  await db
    .update(games)
    .set({
      listed: evaluation.listed,
      buzz: evaluation.buzz,
      signals: evaluation.signals,
      evaluatedAt: now,
      ...(evaluation.listed
        ? {
            lastListedAt: now,
            firstListedAt: sql`coalesce(${games.firstListedAt}, ${now.toISOString()}::timestamptz)`,
          }
        : {}),
    })
    .where(eq(games.id, gameId));
}

export async function clearLastListed(db: Database, gameIds: readonly number[]) {
  if (gameIds.length === 0) return;
  await db
    .update(games)
    .set({ lastListedAt: null })
    .where(and(inArray(games.id, [...gameIds]), eq(games.listed, false)));
}

export async function listGamesNeedingBlurb(db: Database, now: Date) {
  return db
    .select()
    .from(games)
    .where(
      and(
        eq(games.listed, true),
        inArray(games.kind, COLUMN_KINDS),
        or(isNull(games.blurbAt), lt(games.blurbAt, new Date(now.getTime() - DAY_MS))),
      ),
    );
}

export async function saveGameBlurb(db: Database, gameId: number, blurb: string, now: Date) {
  await db.update(games).set({ blurb, blurbAt: now }).where(eq(games.id, gameId));
}

export async function clearGameBlurbs(db: Database, gameIds: readonly number[]) {
  if (gameIds.length === 0) return;
  await db
    .update(games)
    .set({ blurbAt: null })
    .where(inArray(games.id, [...gameIds]));
}

/** 只取以它为主角的报道：顺带提到它的报道会把别的游戏的事实安到它头上 */
export async function listGameReports(db: Database, gameId: number, limit: number) {
  return db
    .select({
      title: sql<string>`coalesce(${items.titleZh}, ${items.title})`,
      summary: items.summaryZh,
      at: sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`,
    })
    .from(gameMentions)
    .innerJoin(items, eq(items.id, gameMentions.itemId))
    .where(and(eq(gameMentions.gameId, gameId), eq(gameMentions.counted, true)))
    .orderBy(desc(items.discoveredAt))
    .limit(limit);
}

const gameCard = {
  id: games.id,
  kind: games.kind,
  steamAppId: games.steamAppId,
  name: games.name,
  nameZh: games.nameZh,
  developers: games.developers,
  publishers: games.publishers,
  majorStudio: games.majorStudio,
  judgeReason: games.judgeReason,
  status: games.status,
  releaseDate: games.releaseDate,
  releasedOn: games.releasedOn,
  imageUrl: games.imageUrl,
  imageSource: games.imageSource,
  blurb: games.blurb,
  buzz: games.buzz,
  signals: games.signals,
  firstListedAt: games.firstListedAt,
  lastListedAt: games.lastListedAt,
  createdAt: games.createdAt,
};

export async function listColumnGames(db: Database, kind: ColumnGameKind, now: Date) {
  const [current, recent] = await Promise.all([
    db
      .select(gameCard)
      .from(games)
      .where(and(eq(games.listed, true), eq(games.kind, kind)))
      .orderBy(desc(games.buzz)),
    db
      .select(gameCard)
      .from(games)
      .where(
        and(
          eq(games.listed, false),
          eq(games.kind, kind),
          gte(games.lastListedAt, new Date(now.getTime() - GAME_RECENT_DAYS * DAY_MS)),
        ),
      )
      .orderBy(desc(games.lastListedAt)),
  ]);
  return { current, recent };
}

export const listIndieGames = (db: Database, now: Date) => listColumnGames(db, 'indie', now);
export const listMajorGames = (db: Database, now: Date) => listColumnGames(db, 'major', now);

export type ColumnGameCard = Awaited<ReturnType<typeof listColumnGames>>['current'][number];

export async function getGameDetail(db: Database, gameId: number, now: Date) {
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (!game) return undefined;
  const [samples, mentions] = await Promise.all([
    db
      .select({ metric: gameSamples.metric, at: gameSamples.sampledAt, value: gameSamples.value })
      .from(gameSamples)
      .where(
        and(
          eq(gameSamples.gameId, gameId),
          gte(gameSamples.sampledAt, new Date(now.getTime() - 14 * DAY_MS)),
        ),
      )
      .orderBy(gameSamples.sampledAt),
    db
      .select({
        id: items.id,
        title: sql<string>`coalesce(${items.titleZh}, ${items.title})`,
        url: items.url,
        at: sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`,
        sourceName: sources.name,
        sourceType: sources.type,
        eventId: items.eventId,
        counted: gameMentions.counted,
      })
      .from(gameMentions)
      .innerJoin(items, eq(items.id, gameMentions.itemId))
      .innerJoin(sources, eq(sources.id, items.sourceId))
      .where(eq(gameMentions.gameId, gameId))
      .orderBy(desc(items.discoveredAt))
      .limit(50),
  ]);
  return { game, samples, mentions };
}

export type GameDetail = NonNullable<Awaited<ReturnType<typeof getGameDetail>>>;

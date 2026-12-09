import type { MobileGame, MobileGameRank } from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import { mobileGameRanks, mobileGameRevenue, mobileGames } from './schema';

export async function saveMobileGames(db: Database, games: readonly MobileGame[]) {
  if (games.length === 0) return;
  await db
    .insert(mobileGames)
    .values([...games])
    .onConflictDoUpdate({
      target: mobileGames.appId,
      set: {
        name: sql`excluded.name`,
        publisher: sql`coalesce(excluded.publisher, ${mobileGames.publisher})`,
        iconUrl: sql`coalesce(excluded.icon_url, ${mobileGames.iconUrl})`,
        url: sql`coalesce(excluded.url, ${mobileGames.url})`,
      },
      setWhere: sql`(${mobileGames.name}, ${mobileGames.publisher}, ${mobileGames.iconUrl}, ${mobileGames.url})
        is distinct from (excluded.name, coalesce(excluded.publisher, ${mobileGames.publisher}),
          coalesce(excluded.icon_url, ${mobileGames.iconUrl}), coalesce(excluded.url, ${mobileGames.url}))`,
    });
}

export async function saveMobileChart(
  db: Database,
  day: string,
  games: readonly MobileGame[],
  ranks: readonly MobileGameRank[],
) {
  await db.transaction(async (tx) => {
    await saveMobileGames(tx, games);
    await tx.delete(mobileGameRanks).where(
      and(
        eq(mobileGameRanks.day, day),
        ranks.length > 0
          ? sql`${mobileGameRanks.appId} not in (${sql.join(
              ranks.map((rank) => sql`${rank.appId}`),
              sql`, `,
            )})`
          : undefined,
      ),
    );
    if (ranks.length === 0) return;
    await tx
      .insert(mobileGameRanks)
      .values(ranks.map((rank) => ({ day, ...rank })))
      .onConflictDoUpdate({
        target: [mobileGameRanks.day, mobileGameRanks.appId],
        set: { rank: sql`excluded.rank` },
        setWhere: sql`${mobileGameRanks.rank} <> excluded.rank`,
      });
  });
}

export async function listMobileGamesMissingInfo(db: Database, limit: number) {
  const rows = await db
    .select({ appId: mobileGames.appId })
    .from(mobileGames)
    .where(or(isNull(mobileGames.publisher), isNull(mobileGames.iconUrl)))
    .limit(limit);
  return rows.map((row) => row.appId);
}

export async function getMobileRevenueBounds(db: Database) {
  const [row] = await db
    .select({
      firstRevenueDay: sql<string | null>`(select min(day)::text from ${mobileGameRevenue})`,
      lastRevenueDay: sql<string | null>`(select max(day)::text from ${mobileGameRevenue})`,
      lastRankDay: sql<string | null>`(select max(day)::text from ${mobileGameRanks})`,
    })
    .from(sql`(select 1) as one`);
  return {
    firstRevenueDay: row?.firstRevenueDay ?? null,
    lastRevenueDay: row?.lastRevenueDay ?? null,
    lastRankDay: row?.lastRankDay ?? null,
  };
}

async function revenueTotals(db: Database, from: string, to: string) {
  return db
    .select({
      appId: mobileGameRevenue.appId,
      revenue: sql<number>`sum(${mobileGameRevenue.revenue})::float8`,
      days: sql<number>`count(*)::int`,
    })
    .from(mobileGameRevenue)
    .where(and(gte(mobileGameRevenue.day, from), lte(mobileGameRevenue.day, to)))
    .groupBy(mobileGameRevenue.appId)
    .orderBy(desc(sql`sum(${mobileGameRevenue.revenue})`));
}

async function chartRanks(db: Database, day: string, appIds: readonly string[]) {
  if (appIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ appId: mobileGameRanks.appId, rank: mobileGameRanks.rank })
    .from(mobileGameRanks)
    .where(
      and(
        inArray(mobileGameRanks.appId, [...appIds]),
        eq(
          mobileGameRanks.day,
          sql`(select max(day) from ${mobileGameRanks} where day <= ${day}::date)`,
        ),
      ),
    );
  return new Map(rows.map((row) => [row.appId, row.rank]));
}

export async function getMobileRevenueRanking(
  db: Database,
  period: { from: string; to: string },
  previous: { from: string; to: string },
  limit = 100,
) {
  const [current, before] = await Promise.all([
    revenueTotals(db, period.from, period.to),
    revenueTotals(db, previous.from, previous.to),
  ]);
  const top = current.slice(0, limit);
  const ids = top.map((row) => row.appId);
  const previousRank = new Map(before.map((row, index) => [row.appId, index + 1]));
  const seriesFrom = sql`(${period.to}::date - 29)`;
  const [games, ranks, series] = await Promise.all([
    ids.length > 0
      ? db.select().from(mobileGames).where(inArray(mobileGames.appId, ids))
      : Promise.resolve([]),
    chartRanks(db, period.to, ids),
    ids.length > 0
      ? db
          .select({
            appId: mobileGameRevenue.appId,
            day: mobileGameRevenue.day,
            revenue: mobileGameRevenue.revenue,
          })
          .from(mobileGameRevenue)
          .where(
            and(
              inArray(mobileGameRevenue.appId, ids),
              sql`${mobileGameRevenue.day} >= ${seriesFrom}`,
              lte(mobileGameRevenue.day, period.to),
            ),
          )
          .orderBy(asc(mobileGameRevenue.day))
      : Promise.resolve([]),
  ]);
  const byId = new Map(games.map((game) => [game.appId, game]));
  const seriesById = new Map<string, { day: string; revenue: number }[]>();
  for (const point of series) {
    seriesById.set(point.appId, [
      ...(seriesById.get(point.appId) ?? []),
      { day: point.day, revenue: point.revenue },
    ]);
  }
  return top.map((row, index) => {
    const game = byId.get(row.appId);
    return {
      rank: index + 1,
      previousRank: previousRank.get(row.appId) ?? null,
      appId: row.appId,
      name: game?.name ?? row.appId,
      publisher: game?.publisher ?? null,
      iconUrl: game?.iconUrl ?? null,
      url: game?.url ?? null,
      revenue: row.revenue,
      days: row.days,
      chartRank: ranks.get(row.appId) ?? null,
      series: seriesById.get(row.appId) ?? [],
    };
  });
}

export type MobileRevenueRow = Awaited<ReturnType<typeof getMobileRevenueRanking>>[number];

export async function getMobileChart(db: Database, day: string, limit = 100) {
  return db
    .select({
      rank: mobileGameRanks.rank,
      appId: mobileGames.appId,
      name: mobileGames.name,
      publisher: mobileGames.publisher,
      iconUrl: mobileGames.iconUrl,
      url: mobileGames.url,
    })
    .from(mobileGameRanks)
    .innerJoin(mobileGames, eq(mobileGames.appId, mobileGameRanks.appId))
    .where(eq(mobileGameRanks.day, day))
    .orderBy(asc(mobileGameRanks.rank))
    .limit(limit);
}

export type MobileChartRow = Awaited<ReturnType<typeof getMobileChart>>[number];

export async function getMobileGameDetail(db: Database, appId: string) {
  const [game] = await db.select().from(mobileGames).where(eq(mobileGames.appId, appId));
  if (!game) return null;
  const bounds = await getMobileRevenueBounds(db);
  // 以最近一天有数据的日期为准，和收入榜能选的月份一致
  const lastDay = bounds.lastRevenueDay ?? bounds.lastRankDay;
  if (!lastDay) return { game, daily: [], monthly: [], ranks: [], chartRank: null };
  const from = sql`(${lastDay}::date - 364)`;
  const [daily, monthly, ranks] = await Promise.all([
    db
      .select({ day: mobileGameRevenue.day, revenue: mobileGameRevenue.revenue })
      .from(mobileGameRevenue)
      .where(and(eq(mobileGameRevenue.appId, appId), sql`${mobileGameRevenue.day} >= ${from}`))
      .orderBy(asc(mobileGameRevenue.day)),
    db.execute<{ month: string; revenue: number; days: number; rank: number }>(sql`
      with monthly as (
        select app_id, to_char(day, 'YYYY-MM') as month, sum(revenue)::float8 as revenue,
          count(*)::int as days
        from ${mobileGameRevenue}
        where day >= date_trunc('month', ${lastDay}::date - 364)
        group by 1, 2
      ), ranked as (
        select *, rank() over (partition by month order by revenue desc)::int as rank from monthly
      )
      select month, revenue, days, rank from ranked where app_id = ${appId} order by month`),
    db
      .select({ day: mobileGameRanks.day, rank: mobileGameRanks.rank })
      .from(mobileGameRanks)
      .where(and(eq(mobileGameRanks.appId, appId), sql`${mobileGameRanks.day} >= ${from}`))
      .orderBy(asc(mobileGameRanks.day)),
  ]);
  const lastRank = ranks.at(-1);
  return {
    game,
    daily,
    monthly: monthly.rows,
    ranks,
    chartRank: lastRank && lastRank.day === bounds.lastRankDay ? lastRank.rank : null,
  };
}

export type MobileGameDetail = NonNullable<Awaited<ReturnType<typeof getMobileGameDetail>>>;

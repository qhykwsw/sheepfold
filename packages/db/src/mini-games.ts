import {
  isMiniGameChart,
  MINI_GAME_CHARTS,
  MINI_GAME_PLATFORMS,
  mergeChangeLogs,
  miniGameNameKey,
  shanghaiDay,
  shiftDay,
  type MiniGameChangeLog,
  type MiniGameChart,
  type MiniGameListingInput,
  type MiniGamePlatform,
  type MiniGameRankChange,
  type MiniGameRankInput,
  type MiniGameSampleInput,
} from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import { miniGameListings, miniGameRanks, miniGameSamples, miniGames } from './schema';

const DETAIL_DAYS = 60;

const listingKey = (platform: string, platformId: string) => `${platform}\u0000${platformId}`;

function listingsWhere(keys: readonly { platform: string; platformId: string }[]) {
  const byPlatform = new Map<string, string[]>();
  for (const key of keys) {
    byPlatform.set(key.platform, [...(byPlatform.get(key.platform) ?? []), key.platformId]);
  }
  return or(
    ...[...byPlatform].map(([platform, ids]) =>
      and(eq(miniGameListings.platform, platform), inArray(miniGameListings.platformId, ids)),
    ),
  );
}

export async function saveMiniGameListings(
  db: Database,
  listings: readonly MiniGameListingInput[],
  now: Date,
): Promise<{ added: number; linked: number; gameIds: Map<string, number> }> {
  const unique = [
    ...new Map(
      listings.map((listing) => [listingKey(listing.platform, listing.platformId), listing]),
    ).values(),
  ];
  const gameIds = new Map<string, number>();
  if (unique.length === 0) return { added: 0, linked: 0, gameIds };
  const today = shanghaiDay(now);

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({
        platform: miniGameListings.platform,
        platformId: miniGameListings.platformId,
        gameId: miniGameListings.gameId,
        detail: miniGameListings.detail,
      })
      .from(miniGameListings)
      .where(listingsWhere(unique));
    const known = new Map(existing.map((row) => [listingKey(row.platform, row.platformId), row]));
    for (const [key, row] of known) gameIds.set(key, row.gameId);

    const fresh = unique.filter((l) => !known.has(listingKey(l.platform, l.platformId)));
    const keys = [...new Set(fresh.map((listing) => miniGameNameKey(listing.name)))];
    let added = 0;
    let linked = 0;
    if (fresh.length > 0) {
      const byKey = new Map<string, MiniGameListingInput>();
      for (const listing of fresh) {
        const key = miniGameNameKey(listing.name);
        if (!byKey.has(key) || listing.platform === 'taptap') byKey.set(key, listing);
      }
      const inserted = await tx
        .insert(miniGames)
        .values(
          [...byKey].map(([nameKey, listing]) => ({
            name: listing.name,
            nameKey,
            developer: listing.developer,
            tags: listing.tags,
            aiMade: listing.aiMade,
            iconUrl: listing.iconUrl,
            firstSeenAt: now,
          })),
        )
        .onConflictDoNothing({ target: miniGames.nameKey })
        .returning({ nameKey: miniGames.nameKey });
      added = inserted.length;
      const newKeys = new Set(inserted.map((row) => row.nameKey));
      const games = await tx
        .select({ id: miniGames.id, nameKey: miniGames.nameKey })
        .from(miniGames)
        .where(inArray(miniGames.nameKey, keys));
      const idByKey = new Map(games.map((game) => [game.nameKey, game.id]));
      for (const listing of fresh) {
        const key = miniGameNameKey(listing.name);
        gameIds.set(listingKey(listing.platform, listing.platformId), idByKey.get(key)!);
        if (!newKeys.has(key)) linked += 1;
      }
    }

    await tx
      .insert(miniGameListings)
      .values(
        unique.map((listing) => {
          const key = listingKey(listing.platform, listing.platformId);
          const previous = known.get(key)?.detail;
          const changes = listing.detail.changes as MiniGameChangeLog | undefined;
          return {
            platform: listing.platform,
            platformId: listing.platformId,
            gameId: gameIds.get(key)!,
            name: listing.name,
            url: listing.url,
            developer: listing.developer,
            releasedOn: listing.releasedOn,
            detail:
              changes || previous?.changes
                ? {
                    ...previous,
                    ...listing.detail,
                    changes: mergeChangeLogs(
                      previous?.changes as MiniGameChangeLog | undefined,
                      changes ?? {},
                      today,
                    ),
                  }
                : { ...previous, ...listing.detail },
            firstSeenAt: now,
            lastSeenAt: now,
          };
        }),
      )
      .onConflictDoUpdate({
        target: [miniGameListings.platform, miniGameListings.platformId],
        set: {
          name: sql`excluded.name`,
          url: sql`coalesce(excluded.url, ${miniGameListings.url})`,
          developer: sql`coalesce(excluded.developer, ${miniGameListings.developer})`,
          releasedOn: sql`coalesce(excluded.released_on, ${miniGameListings.releasedOn})`,
          detail: sql`excluded.detail`,
          lastSeenAt: sql`excluded.last_seen_at`,
        },
      });

    const touched = [...new Set(gameIds.values())];
    const games = await tx
      .select({
        id: miniGames.id,
        developer: miniGames.developer,
        tags: miniGames.tags,
        aiMade: miniGames.aiMade,
        iconUrl: miniGames.iconUrl,
      })
      .from(miniGames)
      .where(inArray(miniGames.id, touched));
    const incoming = new Map<number, MiniGameListingInput>();
    const icons = new Map<number, { url: string; taptap: boolean }>();
    for (const listing of unique) {
      const id = gameIds.get(listingKey(listing.platform, listing.platformId))!;
      const taptap = listing.platform === 'taptap';
      if (!incoming.has(id) || taptap) incoming.set(id, listing);
      const icon = icons.get(id);
      if (listing.iconUrl && (!icon || (taptap && !icon.taptap))) {
        icons.set(id, { url: listing.iconUrl, taptap });
      }
    }
    for (const game of games) {
      const listing = incoming.get(game.id);
      if (!listing) continue;
      const taptap = listing.platform === 'taptap';
      const icon = icons.get(game.id);
      const next = {
        developer: taptap
          ? (listing.developer ?? game.developer)
          : (game.developer ?? listing.developer),
        tags: taptap
          ? listing.tags.length > 0
            ? listing.tags
            : game.tags
          : game.tags.length > 0
            ? game.tags
            : listing.tags,
        aiMade: taptap ? listing.aiMade : game.aiMade,
        iconUrl: icon?.taptap ? icon.url : (game.iconUrl ?? icon?.url ?? null),
      };
      if (
        next.developer !== game.developer ||
        next.aiMade !== game.aiMade ||
        next.iconUrl !== game.iconUrl ||
        next.tags.join('\u0000') !== game.tags.join('\u0000')
      ) {
        await tx.update(miniGames).set(next).where(eq(miniGames.id, game.id));
      }
    }
    return { added, linked, gameIds };
  });
}

export async function listMiniGamesWithDeveloper(
  db: Database,
  platform: MiniGamePlatform,
  platformIds: readonly string[],
): Promise<Set<string>> {
  if (platformIds.length === 0) return new Set();
  const rows = await db
    .select({ platformId: miniGameListings.platformId })
    .from(miniGameListings)
    .where(
      and(
        eq(miniGameListings.platform, platform),
        inArray(miniGameListings.platformId, [...platformIds]),
        isNotNull(miniGameListings.developer),
      ),
    );
  return new Set(rows.map((row) => row.platformId));
}

export async function saveMiniGameRanks(
  db: Database,
  ranks: readonly MiniGameRankInput[],
  seenAt: Date,
) {
  const best = new Map<string, MiniGameRankInput>();
  for (const rank of ranks) {
    const key = `${rank.day}\u0000${rank.chart}\u0000${rank.platformId}`;
    if ((best.get(key)?.rank ?? Infinity) > rank.rank) best.set(key, rank);
  }
  const rows = [...best.values()].map((rank) => ({
    ...rank,
    platform: MINI_GAME_CHARTS[rank.chart].platform,
    latestRank: rank.rank,
    seenAt,
  }));
  for (let start = 0; start < rows.length; start += 500) {
    await db
      .insert(miniGameRanks)
      .values(rows.slice(start, start + 500))
      .onConflictDoUpdate({
        target: [
          miniGameRanks.day,
          miniGameRanks.chart,
          miniGameRanks.platform,
          miniGameRanks.platformId,
        ],
        set: {
          rank: sql`case when excluded.platform = 'taptap' then least(${miniGameRanks.rank}, excluded.rank) else excluded.rank end`,
          latestRank: sql`excluded.latest_rank`,
          seenAt: sql`excluded.seen_at`,
        },
      });
  }
}

export async function saveMiniGameSamples(
  db: Database,
  day: string,
  platform: MiniGamePlatform,
  samples: readonly MiniGameSampleInput[],
) {
  const rows = [...new Map(samples.map((sample) => [sample.platformId, sample])).values()];
  for (let start = 0; start < rows.length; start += 500) {
    await db
      .insert(miniGameSamples)
      .values(rows.slice(start, start + 500).map((sample) => ({ day, platform, ...sample })))
      .onConflictDoUpdate({
        target: [miniGameSamples.day, miniGameSamples.platform, miniGameSamples.platformId],
        set: {
          followers: sql`excluded.followers`,
          reviews: sql`excluded.reviews`,
          reservations: sql`excluded.reservations`,
          rating: sql`excluded.rating`,
        },
        setWhere: sql`(${miniGameSamples.followers}, ${miniGameSamples.reviews}, ${miniGameSamples.reservations}, ${miniGameSamples.rating})
          is distinct from (excluded.followers, excluded.reviews, excluded.reservations, excluded.rating)`,
      });
  }
}

function changeOf(
  detail: Record<string, unknown>,
  chart: string,
  day: string,
): MiniGameRankChange | undefined {
  return (detail.changes as MiniGameChangeLog | undefined)?.[chart as MiniGameChart]?.[day];
}

export async function getMiniGameCharts(db: Database) {
  const days = await db
    .select({ chart: miniGameRanks.chart, day: sql<string>`max(${miniGameRanks.day})::text` })
    .from(miniGameRanks)
    .groupBy(miniGameRanks.chart);
  const latest = days.filter((row) => isMiniGameChart(row.chart));
  if (latest.length === 0) return [];
  const previousDays = await db
    .select({ chart: miniGameRanks.chart, day: sql<string>`max(${miniGameRanks.day})::text` })
    .from(miniGameRanks)
    .where(
      or(
        ...latest.map((row) =>
          and(
            eq(miniGameRanks.chart, row.chart),
            sql`${miniGameRanks.day} < ${row.day}::date`,
            sql`${miniGameRanks.day} >= ${shiftDay(row.day, -2)}::date`,
          ),
        ),
      ),
    )
    .groupBy(miniGameRanks.chart);
  const previousDay = new Map(previousDays.map((row) => [row.chart, row.day]));
  const wanted = [...latest, ...[...previousDay].map(([chart, day]) => ({ chart, day }))];
  const rows = await db
    .select({
      chart: miniGameRanks.chart,
      day: sql<string>`${miniGameRanks.day}::text`,
      rank: miniGameRanks.latestRank,
      seenAt: miniGameRanks.seenAt,
      platform: miniGameRanks.platform,
      platformId: miniGameRanks.platformId,
      gameId: miniGameListings.gameId,
      name: miniGameListings.name,
      url: miniGameListings.url,
      developer: miniGameListings.developer,
      detail: miniGameListings.detail,
      aiMade: miniGames.aiMade,
      tags: miniGames.tags,
      iconUrl: miniGames.iconUrl,
    })
    .from(miniGameRanks)
    .innerJoin(
      miniGameListings,
      and(
        eq(miniGameListings.platform, miniGameRanks.platform),
        eq(miniGameListings.platformId, miniGameRanks.platformId),
      ),
    )
    .innerJoin(miniGames, eq(miniGames.id, miniGameListings.gameId))
    .where(
      or(
        ...wanted.map((row) =>
          and(eq(miniGameRanks.chart, row.chart), eq(miniGameRanks.day, row.day)),
        ),
      ),
    )
    .orderBy(asc(miniGameRanks.latestRank), asc(miniGameListings.name));

  const taptapIds = [
    ...new Set(rows.filter((row) => row.platform === 'taptap').map((r) => r.platformId)),
  ];
  const samples =
    taptapIds.length > 0
      ? await db
          .selectDistinctOn([miniGameSamples.platformId], {
            platformId: miniGameSamples.platformId,
            followers: miniGameSamples.followers,
            reviews: miniGameSamples.reviews,
            rating: miniGameSamples.rating,
          })
          .from(miniGameSamples)
          .where(
            and(
              eq(miniGameSamples.platform, 'taptap'),
              inArray(miniGameSamples.platformId, taptapIds),
            ),
          )
          .orderBy(miniGameSamples.platformId, desc(miniGameSamples.day))
      : [];
  const sampleOf = new Map(samples.map((sample) => [sample.platformId, sample]));

  return latest
    .map(({ chart, day }) => {
      const before = previousDay.get(chart);
      const previous = new Map(
        rows
          .filter((row) => row.chart === chart && row.day === before)
          .map((row) => [row.platformId, row.rank]),
      );
      const today = rows.filter((row) => row.chart === chart && row.day === day);
      const lastRound = Math.max(...today.map((row) => row.seenAt.getTime()));
      const games = today
        .filter((row) => row.seenAt.getTime() === lastRound)
        .map((row, index) => {
          const change = changeOf(row.detail, chart, day);
          const previousRank =
            change === 'new'
              ? null
              : typeof change === 'number'
                ? row.rank + change
                : before
                  ? (previous.get(row.platformId) ?? null)
                  : undefined;
          const sample = sampleOf.get(row.platformId);
          return {
            position: index + 1,
            rank: row.rank,
            previousRank,
            gameId: row.gameId,
            platformId: row.platformId,
            name: row.name,
            developer: row.developer,
            url: row.url,
            iconUrl: row.iconUrl,
            aiMade: row.aiMade,
            tags: row.tags,
            followers: sample?.followers ?? null,
            reviews: sample?.reviews ?? null,
            rating: sample?.rating ?? null,
          };
        });
      return {
        chart: chart as MiniGameChart,
        platform: MINI_GAME_CHARTS[chart as MiniGameChart].platform,
        day,
        games,
      };
    })
    .sort(
      (a, b) =>
        Object.keys(MINI_GAME_CHARTS).indexOf(a.chart) -
        Object.keys(MINI_GAME_CHARTS).indexOf(b.chart),
    );
}

export type MiniGameChartList = Awaited<ReturnType<typeof getMiniGameCharts>>[number];
export type MiniGameChartRow = MiniGameChartList['games'][number];

export async function getMiniGameDetail(db: Database, id: number, now: Date) {
  const [game] = await db.select().from(miniGames).where(eq(miniGames.id, id));
  if (!game) return null;
  const listings = await db
    .select({
      platform: miniGameListings.platform,
      platformId: miniGameListings.platformId,
      name: miniGameListings.name,
      url: miniGameListings.url,
      developer: miniGameListings.developer,
      releasedOn: miniGameListings.releasedOn,
      detail: miniGameListings.detail,
      firstSeenAt: miniGameListings.firstSeenAt,
      lastSeenAt: miniGameListings.lastSeenAt,
    })
    .from(miniGameListings)
    .where(eq(miniGameListings.gameId, id))
    .orderBy(asc(miniGameListings.firstSeenAt));
  const since = shiftDay(shanghaiDay(now), -DETAIL_DAYS);
  const where = (table: typeof miniGameRanks | typeof miniGameSamples) =>
    and(
      or(
        ...listings.map((listing) =>
          and(eq(table.platform, listing.platform), eq(table.platformId, listing.platformId)),
        ),
      ),
      gte(table.day, since),
    );
  // 游戏都是随第一个条目一起建的，listings 不会为空
  const [ranks, samples] = await Promise.all([
    db
      .select({
        chart: miniGameRanks.chart,
        day: sql<string>`${miniGameRanks.day}::text`,
        rank: miniGameRanks.rank,
      })
      .from(miniGameRanks)
      .where(where(miniGameRanks))
      .orderBy(asc(miniGameRanks.day)),
    db
      .select({
        platform: miniGameSamples.platform,
        day: sql<string>`${miniGameSamples.day}::text`,
        followers: miniGameSamples.followers,
        reviews: miniGameSamples.reviews,
        reservations: miniGameSamples.reservations,
        rating: miniGameSamples.rating,
      })
      .from(miniGameSamples)
      .where(where(miniGameSamples))
      .orderBy(asc(miniGameSamples.day)),
  ]);
  return {
    game: {
      id: game.id,
      name: game.name,
      developer: game.developer,
      iconUrl: game.iconUrl,
      tags: game.tags,
      aiMade: game.aiMade,
      firstSeenAt: game.firstSeenAt,
    },
    listings: listings
      .map(({ detail, ...listing }) => ({
        ...listing,
        platform: listing.platform as MiniGamePlatform,
        detail: Object.fromEntries(Object.entries(detail).filter(([key]) => key !== 'changes')),
      }))
      .sort(
        (a, b) => MINI_GAME_PLATFORMS.indexOf(a.platform) - MINI_GAME_PLATFORMS.indexOf(b.platform),
      ),
    ranks: ranks.flatMap((row) =>
      isMiniGameChart(row.chart) ? [{ ...row, chart: row.chart }] : [],
    ),
    samples,
  };
}

export type MiniGameDetail = NonNullable<Awaited<ReturnType<typeof getMiniGameDetail>>>;

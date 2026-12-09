import { gameNameKeys, GAME_RECENT_DAYS } from '@sheepfold/domain';
import { arrayOverlaps, eq, gte, inArray, or } from 'drizzle-orm';
import type { Database } from './client';
import { games } from './schema';

const DAY_MS = 86_400_000;

export async function listRerunScope(db: Database, now: Date) {
  return db
    .select()
    .from(games)
    .where(
      or(
        eq(games.listed, true),
        gte(games.lastListedAt, new Date(now.getTime() - GAME_RECENT_DAYS * DAY_MS)),
      ),
    );
}

export type RerunGame = Awaited<ReturnType<typeof listRerunScope>>[number];

export async function getGamesByIds(db: Database, ids: readonly number[]) {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(games)
    .where(inArray(games.id, [...ids]));
}

const primaryKeys = (game: RerunGame) => new Set(gameNameKeys(game.name, game.nameZh));

/** 两行都有 appid 的不算：Steam 上有同名的两款，如 PEAK 和 Peak；只是别名撞上的也不算，别名可能记错 */
export async function findDuplicateGames(db: Database, scope: readonly RerunGame[]) {
  const pairs = new Map<string, { keep: RerunGame; drop: RerunGame; reason: string }>();
  for (const game of scope) {
    const own = primaryKeys(game);
    if (own.size === 0) continue;
    const others = await db
      .select()
      .from(games)
      .where(arrayOverlaps(games.nameKeys, [...game.nameKeys]));
    for (const other of others) {
      if (other.id === game.id || (game.steamAppId !== null && other.steamAppId !== null)) continue;
      const theirs = primaryKeys(other);
      const samePrimary = [...own].some((key) => theirs.has(key));
      const nameOnlyIsAlias =
        (game.steamAppId === null && [...own].some((key) => other.nameKeys.includes(key))) ||
        (other.steamAppId === null && [...theirs].some((key) => game.nameKeys.includes(key)));
      if (!samePrimary && !nameOnlyIsAlias) continue;
      const [keep, drop] =
        game.steamAppId !== null || (other.steamAppId === null && game.id < other.id)
          ? [game, other]
          : [other, game];
      const id = `${Math.min(game.id, other.id)}-${Math.max(game.id, other.id)}`;
      if (!pairs.has(id)) {
        pairs.set(id, {
          keep,
          drop,
          reason: samePrimary ? '名字相同' : '没有商店页的那行的名字是另一行的别名',
        });
      }
    }
  }
  return [...pairs.values()];
}

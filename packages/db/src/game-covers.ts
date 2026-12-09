import { GAME_RECENT_DAYS, type GameImageSource } from '@sheepfold/domain';
import { and, desc, eq, gte, inArray, isNull, lt, or } from 'drizzle-orm';
import type { Database } from './client';
import { gameCoverFiles, games } from './schema';

const DAY_MS = 86_400_000;

export async function listGamesNeedingCover(db: Database, now: Date, limit: number) {
  return db
    .select({
      id: games.id,
      name: games.name,
      nameZh: games.nameZh,
      aliases: games.aliases,
      developers: games.developers,
      releasedOn: games.releasedOn,
      createdAt: games.createdAt,
    })
    .from(games)
    .where(
      and(
        inArray(games.kind, ['indie', 'major']),
        isNull(games.imageUrl),
        or(
          eq(games.listed, true),
          gte(games.lastListedAt, new Date(now.getTime() - GAME_RECENT_DAYS * DAY_MS)),
        ),
        or(
          isNull(games.coverCheckedAt),
          lt(games.coverCheckedAt, new Date(now.getTime() - DAY_MS)),
        ),
      ),
    )
    .orderBy(desc(games.listed), desc(games.buzz), games.id)
    .limit(limit);
}

export interface GameCoverInput {
  source: Exclude<GameImageSource, 'steam'>;
  imageUrl: string;
  file?: { contentType: string; data: Buffer } | undefined;
}

export async function saveGameCover(
  db: Database,
  gameId: number,
  cover: GameCoverInput,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    // 写入期间这款可能已经有了 Steam 头图，那就不覆盖
    const [row] = await tx
      .update(games)
      .set({ imageUrl: cover.imageUrl, imageSource: cover.source, coverCheckedAt: now })
      .where(and(eq(games.id, gameId), isNull(games.imageUrl)))
      .returning({ id: games.id });
    if (!row) return;
    if (cover.file) {
      const file = {
        contentType: cover.file.contentType,
        data: cover.file.data,
      };
      await tx
        .insert(gameCoverFiles)
        .values({ gameId, ...file })
        .onConflictDoUpdate({ target: gameCoverFiles.gameId, set: file });
    } else {
      await tx.delete(gameCoverFiles).where(eq(gameCoverFiles.gameId, gameId));
    }
  });
}

export async function markCoverChecked(db: Database, gameId: number, now: Date): Promise<void> {
  await db.update(games).set({ coverCheckedAt: now }).where(eq(games.id, gameId));
}

export async function getGameCoverFile(db: Database, gameId: number) {
  const [row] = await db
    .select({
      contentType: gameCoverFiles.contentType,
      data: gameCoverFiles.data,
      updatedAt: gameCoverFiles.updatedAt,
    })
    .from(gameCoverFiles)
    .innerJoin(games, eq(games.id, gameCoverFiles.gameId))
    .where(and(eq(gameCoverFiles.gameId, gameId), eq(games.imageSource, 'rawg')));
  return row;
}

import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from './client';
import { gameMentions, games, items, sources } from './schema';

export interface MentionItem {
  itemId: number;
  title: string;
  titleZh: string | null;
  summaryZh: string | null;
  sourceType: string;
  sourceName: string;
  at: Date;
  games: {
    gameId: number;
    name: string;
    nameZh: string | null;
    aliases: string[];
    main: boolean | null;
    checked: boolean;
  }[];
}

export async function listMentionItems(
  db: Database,
  options: { since?: Date; gameIds?: readonly number[]; recheck?: boolean; limit: number },
): Promise<MentionItem[]> {
  const pending = await db
    .selectDistinct({ itemId: gameMentions.itemId, discoveredAt: items.discoveredAt })
    .from(gameMentions)
    .innerJoin(items, eq(items.id, gameMentions.itemId))
    .where(
      and(
        options.recheck ? undefined : isNull(gameMentions.checkedAt),
        options.gameIds ? inArray(gameMentions.gameId, [...options.gameIds]) : undefined,
        options.since ? gte(items.discoveredAt, options.since) : undefined,
      ),
    )
    .orderBy(desc(items.discoveredAt))
    .limit(options.limit);
  return loadMentionItems(
    db,
    pending.map((row) => row.itemId),
  );
}

export async function loadMentionItems(
  db: Database,
  itemIds: readonly number[],
): Promise<MentionItem[]> {
  if (itemIds.length === 0) return [];
  const rows = await db
    .select({
      itemId: items.id,
      title: items.title,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      sourceType: sources.type,
      sourceName: sources.name,
      publishedAt: items.publishedAt,
      discoveredAt: items.discoveredAt,
      gameId: games.id,
      name: games.name,
      nameZh: games.nameZh,
      aliases: games.aliases,
      main: gameMentions.main,
      checkedAt: gameMentions.checkedAt,
    })
    .from(gameMentions)
    .innerJoin(items, eq(items.id, gameMentions.itemId))
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .innerJoin(games, eq(games.id, gameMentions.gameId))
    .where(inArray(gameMentions.itemId, [...itemIds]))
    // 交给模型复核的顺序固定，不随数据库返回行的顺序变
    .orderBy(gameMentions.itemId, games.id);
  const byItem = new Map<number, MentionItem>();
  for (const row of rows) {
    const item = byItem.get(row.itemId) ?? {
      itemId: row.itemId,
      title: row.title,
      titleZh: row.titleZh,
      summaryZh: row.summaryZh,
      sourceType: row.sourceType,
      sourceName: row.sourceName,
      at: row.publishedAt ?? row.discoveredAt,
      games: [],
    };
    item.games.push({
      gameId: row.gameId,
      name: row.name,
      nameZh: row.nameZh,
      aliases: row.aliases,
      main: row.main,
      checked: row.checkedAt !== null,
    });
    byItem.set(row.itemId, item);
  }
  return itemIds.flatMap((id) => byItem.get(id) ?? []);
}

/** 整个 in 列表放一条语句时，Postgres 解析上万对就超过默认的栈深度 */
const MENTION_CHECK_BATCH = 1000;

export async function saveMentionChecks(
  db: Database,
  checks: readonly { gameId: number; itemId: number; counted: boolean }[],
  now: Date,
) {
  for (const counted of [true, false]) {
    const rows = checks.filter((c) => c.counted === counted);
    for (let start = 0; start < rows.length; start += MENTION_CHECK_BATCH) {
      const batch = rows.slice(start, start + MENTION_CHECK_BATCH);
      await db
        .update(gameMentions)
        .set({ counted, checkedAt: now })
        .where(
          sql`(${gameMentions.gameId}, ${gameMentions.itemId}) in (${sql.join(
            batch.map((r) => sql`(${r.gameId}::int, ${r.itemId}::int)`),
            sql`, `,
          )})`,
        );
    }
  }
}

export async function listGameItemTexts(db: Database, gameId: number, limit = 30) {
  return db
    .select({ url: items.url, body: items.body, content: items.content })
    .from(gameMentions)
    .innerJoin(items, eq(items.id, gameMentions.itemId))
    .where(eq(gameMentions.gameId, gameId))
    .orderBy(desc(items.discoveredAt))
    .limit(limit);
}

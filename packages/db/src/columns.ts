import {
  RANKING_COMPARE_DAYS,
  shiftDay,
  type AaMediaArena,
  type Arena,
  type ArenaEntry,
  type CalendarEntry,
  type CalendarKind,
  type Giveaway,
  type LlmBenchmark,
  type RankingSource,
} from '@sheepfold/domain';
import { and, asc, desc, eq, gt, gte, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import {
  calendarEntries,
  competitions,
  earningsReports,
  giveaways,
  llmBenchmarks,
  modelRankings,
} from './schema';

export async function saveArenaLeaderboard(db: Database, entries: ArenaEntry[]): Promise<number> {
  if (entries.length === 0) return 0;
  const rows = await db
    .insert(modelRankings)
    .values(entries)
    .onConflictDoNothing({
      target: [
        modelRankings.source,
        modelRankings.arena,
        modelRankings.publishDate,
        modelRankings.modelName,
      ],
    })
    .returning({ id: modelRankings.id });
  return rows.length;
}

export async function getArenaLeaderboard(
  db: Database,
  source: RankingSource,
  arena: Arena | AaMediaArena,
  limit: number,
) {
  const board = and(eq(modelRankings.source, source), eq(modelRankings.arena, arena));
  const earlier = (before: string | undefined) =>
    db
      .selectDistinct({ publishDate: modelRankings.publishDate })
      .from(modelRankings)
      .where(before ? and(board, lte(modelRankings.publishDate, before)) : board)
      .orderBy(desc(modelRankings.publishDate));
  const [latest, last] = (await earlier(undefined).limit(2)).map((row) => row.publishDate);
  if (!latest) return undefined;
  const days = RANKING_COMPARE_DAYS[source];
  const previous =
    days === null ? last : (await earlier(shiftDay(latest, -days)).limit(1))[0]?.publishDate;
  const [rows, previousRows] = await Promise.all([
    db
      .select()
      .from(modelRankings)
      .where(and(board, eq(modelRankings.publishDate, latest)))
      .orderBy(asc(modelRankings.rank), desc(modelRankings.rating))
      .limit(limit),
    previous
      ? db
          .select({ modelName: modelRankings.modelName, rank: modelRankings.rank })
          .from(modelRankings)
          .where(and(board, eq(modelRankings.publishDate, previous)))
      : [],
  ]);
  const previousRank = new Map(previousRows.map((row) => [row.modelName, row.rank]));
  return {
    source,
    arena,
    publishDate: latest,
    previousDate: previous ?? null,
    rows: rows.map((row) => ({
      rank: row.rank,
      modelName: row.modelName,
      organization: row.organization,
      license: row.license,
      rating: row.rating,
      ratingLower: row.ratingLower,
      ratingUpper: row.ratingUpper,
      votes: row.votes,
      previousRank: previous ? (previousRank.get(row.modelName) ?? null) : undefined,
    })),
  };
}

export type ArenaLeaderboard = NonNullable<Awaited<ReturnType<typeof getArenaLeaderboard>>>;

export async function saveLlmBenchmarks(db: Database, rows: LlmBenchmark[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(llmBenchmarks)
    .values(rows)
    .onConflictDoUpdate({
      target: [llmBenchmarks.day, llmBenchmarks.modelId],
      set: {
        name: sql`excluded.name`,
        creator: sql`excluded.creator`,
        intelligenceIndex: sql`excluded.intelligence_index`,
        codingIndex: sql`excluded.coding_index`,
        mathIndex: sql`excluded.math_index`,
        priceBlended: sql`excluded.price_blended`,
        priceInput: sql`excluded.price_input`,
        priceOutput: sql`excluded.price_output`,
        outputSpeed: sql`excluded.output_speed`,
        timeToFirstToken: sql`excluded.time_to_first_token`,
        fetchedAt: sql`now()`,
      },
    });
}

export async function getLlmBenchmarks(db: Database, limit: number) {
  const days = db
    .selectDistinct({ day: llmBenchmarks.day })
    .from(llmBenchmarks)
    .orderBy(desc(llmBenchmarks.day));
  const [latest] = await days.limit(1);
  if (!latest) return undefined;
  const compareDays = RANKING_COMPARE_DAYS.artificial_analysis ?? 1;
  const [previous] = await db
    .selectDistinct({ day: llmBenchmarks.day })
    .from(llmBenchmarks)
    .where(lte(llmBenchmarks.day, shiftDay(latest.day, -compareDays)))
    .orderBy(desc(llmBenchmarks.day))
    .limit(1);
  const byIndex = [
    sql`${llmBenchmarks.intelligenceIndex} desc nulls last`,
    asc(llmBenchmarks.name),
  ];
  const [rows, previousRows] = await Promise.all([
    db
      .select({
        modelId: llmBenchmarks.modelId,
        name: llmBenchmarks.name,
        creator: llmBenchmarks.creator,
        intelligenceIndex: llmBenchmarks.intelligenceIndex,
        codingIndex: llmBenchmarks.codingIndex,
        mathIndex: llmBenchmarks.mathIndex,
        priceBlended: llmBenchmarks.priceBlended,
        priceInput: llmBenchmarks.priceInput,
        priceOutput: llmBenchmarks.priceOutput,
        outputSpeed: llmBenchmarks.outputSpeed,
        timeToFirstToken: llmBenchmarks.timeToFirstToken,
      })
      .from(llmBenchmarks)
      .where(eq(llmBenchmarks.day, latest.day))
      .orderBy(...byIndex)
      .limit(limit),
    previous
      ? db
          .select({ modelId: llmBenchmarks.modelId })
          .from(llmBenchmarks)
          .where(
            and(
              eq(llmBenchmarks.day, previous.day),
              sql`${llmBenchmarks.intelligenceIndex} is not null`,
            ),
          )
          .orderBy(...byIndex)
      : [],
  ]);
  const previousRank = new Map(previousRows.map((row, index) => [row.modelId, index + 1]));
  return {
    day: latest.day,
    previousDay: previous?.day ?? null,
    rows: rows.map((row, index) => ({
      ...row,
      rank: row.intelligenceIndex === null ? null : index + 1,
      previousRank: previous ? (previousRank.get(row.modelId) ?? null) : undefined,
    })),
  };
}

export type LlmBenchmarks = NonNullable<Awaited<ReturnType<typeof getLlmBenchmarks>>>;

export async function hasLlmBenchmarks(db: Database): Promise<boolean> {
  const [row] = await db.select({ id: llmBenchmarks.id }).from(llmBenchmarks).limit(1);
  return Boolean(row);
}

export async function saveGiveaways(
  db: Database,
  source: string,
  list: Giveaway[],
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const giveaway of list) {
      const { source: _source, externalId: _externalId, ...fields } = giveaway;
      await tx
        .insert(giveaways)
        .values({ ...giveaway, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [giveaways.source, giveaways.externalId],
          set: { ...fields, lastSeenAt: now, endedAt: null },
        });
    }
    await tx
      .update(giveaways)
      .set({ endedAt: now })
      .where(
        and(
          eq(giveaways.source, source),
          isNull(giveaways.endedAt),
          list.length > 0
            ? notInArray(
                giveaways.externalId,
                list.map((g) => g.externalId),
              )
            : undefined,
        ),
      );
  });
}

const giveawayFields = {
  id: giveaways.id,
  source: giveaways.source,
  title: giveaways.title,
  platforms: giveaways.platforms,
  worth: giveaways.worth,
  imageUrl: giveaways.imageUrl,
  url: giveaways.url,
  description: giveaways.description,
  startsAt: giveaways.startsAt,
  endsAt: giveaways.endsAt,
};

export async function listGiveaways(db: Database, now: Date) {
  const open = and(
    isNull(giveaways.endedAt),
    or(isNull(giveaways.endsAt), gt(giveaways.endsAt, now)),
  );
  const [active, upcoming] = await Promise.all([
    db
      .select(giveawayFields)
      .from(giveaways)
      .where(and(open, or(isNull(giveaways.startsAt), lte(giveaways.startsAt, now))))
      .orderBy(asc(sql`coalesce(${giveaways.endsAt}, 'infinity'::timestamptz)`), asc(giveaways.id)),
    db
      .select(giveawayFields)
      .from(giveaways)
      .where(and(open, gt(giveaways.startsAt, now)))
      .orderBy(asc(giveaways.startsAt)),
  ]);
  return { active, upcoming };
}

export type GiveawayRow = Awaited<ReturnType<typeof listGiveaways>>['active'][number];

export async function saveCalendarEntries(
  db: Database,
  kind: CalendarKind,
  source: string,
  entries: CalendarEntry[],
  today: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const entry of entries) {
      await tx
        .insert(calendarEntries)
        .values(entry)
        .onConflictDoUpdate({
          target: [calendarEntries.kind, calendarEntries.externalId],
          set: {
            date: entry.date,
            title: entry.title,
            subject: entry.subject,
            url: entry.url,
            detail: entry.detail,
            updatedAt: sql`now()`,
          },
        });
    }
    await tx.delete(calendarEntries).where(
      and(
        eq(calendarEntries.kind, kind),
        eq(calendarEntries.source, source),
        gte(calendarEntries.date, today),
        entries.length > 0
          ? notInArray(
              calendarEntries.externalId,
              entries.map((e) => e.externalId),
            )
          : undefined,
      ),
    );
  });
}

export async function listEarningsCalendar(db: Database, from: string, to: string) {
  return db
    .select({
      id: calendarEntries.id,
      date: calendarEntries.date,
      title: calendarEntries.title,
      subject: calendarEntries.subject,
      url: calendarEntries.url,
      detail: calendarEntries.detail,
    })
    .from(calendarEntries)
    .where(
      and(
        eq(calendarEntries.kind, 'earnings'),
        gte(calendarEntries.date, from),
        lt(calendarEntries.date, to),
      ),
    )
    .orderBy(asc(calendarEntries.date), asc(calendarEntries.subject));
}

export type EarningsCalendarRow = Awaited<ReturnType<typeof listEarningsCalendar>>[number];

export async function listLicenseBatches(db: Database, limit: number) {
  return db
    .select({
      id: calendarEntries.id,
      date: calendarEntries.date,
      title: calendarEntries.title,
      subject: calendarEntries.subject,
      url: calendarEntries.url,
      count: sql<number>`coalesce((${calendarEntries.detail}->>'count')::int, 0)`,
    })
    .from(calendarEntries)
    .where(eq(calendarEntries.kind, 'license_batch'))
    .orderBy(desc(calendarEntries.date), asc(calendarEntries.subject))
    .limit(limit);
}

export type LicenseBatchRow = Awaited<ReturnType<typeof listLicenseBatches>>[number];

export async function getCalendarEntry(db: Database, id: number) {
  const [row] = await db.select().from(calendarEntries).where(eq(calendarEntries.id, id));
  return row;
}

export async function getColumnFreshness(db: Database) {
  const [row] = await db
    .select({
      rankings: sql<Date | null>`(select max(${modelRankings.fetchedAt}) from ${modelRankings})`,
      benchmarks: sql<Date | null>`(select max(${llmBenchmarks.fetchedAt}) from ${llmBenchmarks})`,
      giveaways: sql<Date | null>`(select max(${giveaways.lastSeenAt}) from ${giveaways})`,
      licenses: sql<Date | null>`(select max(${calendarEntries.updatedAt}) from ${calendarEntries} where ${calendarEntries.kind} = 'license_batch')`,
      earnings: sql<Date | null>`(select max(${earningsReports.updatedAt}) from ${earningsReports})`,
      competitions: sql<Date | null>`(select max(${competitions.lastSeenAt}) from ${competitions})`,
    })
    .from(sql`(select 1) as one`);
  const toDate = (value: Date | string | null | undefined) => (value ? new Date(value) : null);
  return {
    rankings: toDate(row?.rankings),
    benchmarks: toDate(row?.benchmarks),
    giveaways: toDate(row?.giveaways),
    licenses: toDate(row?.licenses),
    earnings: toDate(row?.earnings),
    competitions: toDate(row?.competitions),
  };
}

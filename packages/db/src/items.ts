import {
  ACTIVE_ITEM_STAGES,
  IMPORTANT_THRESHOLD,
  type ActiveItemStage,
  type BodySource,
  type DomainSlug,
  type ItemAnalysis,
  type ItemStage,
} from '@sheepfold/domain';
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import { events, items, llmCalls, sources } from './schema';

const REQUEUE_AFTER_MINUTES = 15;
export const MAX_STAGE_ATTEMPTS = 3;

export async function claimItemsForStage(
  db: Database,
  stage: ActiveItemStage,
  limit: number,
  now: Date,
): Promise<number[]> {
  const stale = new Date(now.getTime() - REQUEUE_AFTER_MINUTES * 60_000);
  const candidates = db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.stage, stage), or(isNull(items.queuedAt), lt(items.queuedAt, stale))))
    .orderBy(desc(sql`coalesce(${items.publishedAt}, ${items.discoveredAt})`))
    .limit(limit)
    .for('update', { skipLocked: true });
  const rows = await db
    .update(items)
    .set({ queuedAt: now })
    .where(inArray(items.id, candidates))
    .returning({ id: items.id });
  return rows.map((row) => row.id);
}

export async function getItemForProcessing(db: Database, itemId: number) {
  const [row] = await db
    .select({
      item: items,
      source: {
        name: sources.name,
        type: sources.type,
        slug: sources.slug,
        domains: sources.domains,
      },
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(eq(items.id, itemId));
  return row;
}

export type ItemForProcessing = NonNullable<Awaited<ReturnType<typeof getItemForProcessing>>>;

const advance = (stage: 'enrich' | 'embed' | 'done') => ({
  stage,
  stageAttempts: 0,
  stageError: null,
  queuedAt: null,
});

export async function saveExtraction(
  db: Database,
  itemId: number,
  result: { body: string | null; bodySource: BodySource },
): Promise<void> {
  await db
    .update(items)
    .set({ ...result, ...advance('enrich') })
    .where(and(eq(items.id, itemId), eq(items.stage, 'extract')));
}

export async function saveEnrichment(
  db: Database,
  itemId: number,
  analysis: ItemAnalysis,
  bodyZh: string | null,
  now: Date,
): Promise<void> {
  const relevant = analysis.domains.length > 0;
  await db
    .update(items)
    .set({
      language: analysis.language,
      titleZh: analysis.titleZh,
      summaryZh: analysis.summaryZh,
      keyPoints: analysis.keyPoints,
      itemDomains: analysis.domains,
      importance: analysis.importance,
      importanceReason: analysis.importanceReason,
      bodyZh,
      ...(relevant ? advance('embed') : { processedAt: now, ...advance('done') }),
    })
    .where(and(eq(items.id, itemId), eq(items.stage, 'enrich')));
}

export async function saveEmbedding(
  db: Database,
  itemId: number,
  embedding: number[],
  now: Date,
): Promise<void> {
  await db
    .update(items)
    .set({ embedding, processedAt: now, ...advance('done') })
    .where(and(eq(items.id, itemId), eq(items.stage, 'embed')));
}

export async function recordStageFailure(
  db: Database,
  itemId: number,
  stage: ActiveItemStage,
  error: string,
): Promise<'retry' | 'failed'> {
  const [row] = await db
    .update(items)
    .set({
      stageAttempts: sql`${items.stageAttempts} + 1`,
      stageError: error.slice(0, 2000),
      stage: sql`case when ${items.stageAttempts} + 1 >= ${MAX_STAGE_ATTEMPTS} then 'failed'::item_stage else ${items.stage} end`,
      failedStage: sql`case when ${items.stageAttempts} + 1 >= ${MAX_STAGE_ATTEMPTS} then ${stage}::item_stage else null end`,
    })
    .where(and(eq(items.id, itemId), eq(items.stage, stage)))
    .returning({ stage: items.stage });
  return row?.stage === 'failed' ? 'failed' : 'retry';
}

export async function recordStageDeferral(
  db: Database,
  itemId: number,
  stage: ActiveItemStage,
  error: string,
  now: Date,
): Promise<void> {
  await db
    .update(items)
    .set({ stageError: error.slice(0, 2000), queuedAt: now })
    .where(and(eq(items.id, itemId), eq(items.stage, stage)));
}

export async function listFailedItems(db: Database) {
  return db
    .select({
      id: items.id,
      title: items.title,
      failedStage: items.failedStage,
      stageError: items.stageError,
      discoveredAt: items.discoveredAt,
      sourceName: sources.name,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(eq(items.stage, 'failed'))
    .orderBy(desc(items.discoveredAt), desc(items.id));
}

export async function requeueFailedItems(db: Database, itemIds: readonly number[]) {
  return db.transaction(async (tx) => {
    const requeued: { id: number; stage: ItemStage }[] = [];
    // 分批，免得一条语句的参数太多
    for (let offset = 0; offset < itemIds.length; offset += 1000) {
      const rows = await tx
        .update(items)
        .set({
          stage: sql`${items.failedStage}`,
          failedStage: null,
          stageAttempts: 0,
          stageError: null,
          queuedAt: null,
        })
        .where(
          and(
            inArray(items.id, itemIds.slice(offset, offset + 1000)),
            eq(items.stage, 'failed'),
            inArray(items.failedStage, ACTIVE_ITEM_STAGES),
          ),
        )
        .returning({ id: items.id, stage: items.stage });
      requeued.push(...rows);
    }
    return requeued;
  });
}

export async function recordLlmCall(
  db: Database,
  call: typeof llmCalls.$inferInsert,
): Promise<void> {
  await db.insert(llmCalls).values(call);
}

export interface FeedFilter {
  domain?: DomainSlug | undefined;
  importantOnly?: boolean | undefined;
  before?: { at: Date; id: number } | undefined;
  limit: number;
}

const feedTime = sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`;

export async function listFeedItems(db: Database, filter: FeedFilter) {
  const rows = await db
    .select({
      id: items.id,
      url: items.url,
      title: items.title,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      importance: items.importance,
      itemDomains: items.itemDomains,
      language: items.language,
      tags: items.tags,
      at: feedTime.mapWith(items.discoveredAt),
      sourceName: sources.name,
      sourceType: sources.type,
      sourceTier: sources.tier,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(
      and(
        eq(items.stage, 'done'),
        ne(sources.type, 'hotlist'),
        sql`cardinality(${items.itemDomains}) > 0`,
        filter.domain ? sql`${filter.domain} = any(${items.itemDomains})` : undefined,
        filter.importantOnly ? sql`${items.importance} >= ${IMPORTANT_THRESHOLD}` : undefined,
        filter.before
          ? sql`(${feedTime}, ${items.id}) < (${filter.before.at.toISOString()}::timestamptz, ${filter.before.id})`
          : undefined,
      ),
    )
    .orderBy(desc(feedTime), desc(items.id))
    .limit(filter.limit);
  return rows;
}

export type FeedItem = Awaited<ReturnType<typeof listFeedItems>>[number];

export async function getItemDetail(db: Database, itemId: number) {
  const [row] = await db
    .select({
      id: items.id,
      url: items.url,
      title: items.title,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      keyPoints: items.keyPoints,
      body: items.body,
      bodyZh: items.bodyZh,
      bodySource: items.bodySource,
      language: items.language,
      importance: items.importance,
      importanceReason: items.importanceReason,
      itemDomains: items.itemDomains,
      tags: items.tags,
      author: items.author,
      publishedAt: items.publishedAt,
      discoveredAt: items.discoveredAt,
      stage: items.stage,
      eventId: items.eventId,
      eventTitleZh: events.titleZh,
      eventSourceCount: events.sourceCount,
      eventItemCount: events.itemCount,
      sourceName: sources.name,
      sourceType: sources.type,
      sourceTier: sources.tier,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .leftJoin(events, eq(events.id, items.eventId))
    .where(eq(items.id, itemId));
  return row;
}

export type ItemDetail = NonNullable<Awaited<ReturnType<typeof getItemDetail>>>;

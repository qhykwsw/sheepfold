import {
  canonicalItemKey,
  healthAfterFailure,
  initialStage,
  type FetchErrorKind,
  type FetchedItem,
  type RunStatus,
  type RunTrigger,
} from '@sheepfold/domain';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from './client';
import { fetchRuns, items, sources } from './schema';

export async function startFetchRun(
  db: Database,
  input: { sourceId: number; configId: number | null; trigger: RunTrigger; startedAt: Date },
): Promise<number> {
  const [row] = await db.insert(fetchRuns).values(input).returning({ id: fetchRuns.id });
  return row!.id;
}

export async function completeFetchRun(
  db: Database,
  input: { runId: number; sourceId: number; fetched: FetchedItem[]; finishedAt: Date },
): Promise<{ itemsNew: number }> {
  return db.transaction(async (tx) => {
    const [known] = await tx
      .select({ id: items.id })
      .from(items)
      .where(eq(items.sourceId, input.sourceId))
      .limit(1);
    const inserted =
      input.fetched.length === 0
        ? []
        : await tx
            .insert(items)
            .values(
              input.fetched.map((item) => {
                // 发布时间不晚于发现时间：巨潮资讯等给的是次日的披露日期，前一晚就已挂出
                const publishedAt =
                  item.publishedAt && item.publishedAt > input.finishedAt
                    ? input.finishedAt
                    : item.publishedAt;
                return {
                  sourceId: input.sourceId,
                  fetchRunId: input.runId,
                  externalId: item.externalId,
                  url: item.url,
                  title: item.title,
                  summary: item.summary,
                  content: item.content,
                  author: item.author,
                  publishedAt,
                  discoveredAt: input.finishedAt,
                  raw: item.raw,
                  canonicalKey: canonicalItemKey(item.url),
                  tags: item.tags ?? [],
                  stage: initialStage(publishedAt, input.finishedAt, !known),
                };
              }),
            )
            .onConflictDoNothing()
            .returning({ id: items.id, canonicalKey: items.canonicalKey });

    const insertedKeys = new Set(inserted.map((row) => row.canonicalKey));
    for (const item of input.fetched) {
      const key = canonicalItemKey(item.url);
      if (!key || insertedKeys.has(key) || !item.tags?.length) continue;
      await tx
        .update(items)
        .set({
          tags: sql`(select array_agg(distinct tag order by tag) from unnest(${items.tags} || ${sql.param(item.tags)}::text[]) as tag)`,
        })
        .where(eq(items.canonicalKey, key));
    }

    await tx
      .update(fetchRuns)
      .set({
        status: 'succeeded',
        finishedAt: input.finishedAt,
        durationMs: sql`(extract(epoch from (${input.finishedAt.toISOString()}::timestamptz - ${fetchRuns.startedAt})) * 1000)::int`,
        itemsFetched: input.fetched.length,
        itemsNew: inserted.length,
      })
      .where(eq(fetchRuns.id, input.runId));

    await tx
      .update(sources)
      .set({
        health: 'healthy',
        consecutiveFailures: 0,
        lastFetchedAt: input.finishedAt,
        lastSucceededAt: input.finishedAt,
      })
      .where(eq(sources.id, input.sourceId));

    return { itemsNew: inserted.length };
  });
}

export async function failFetchRun(
  db: Database,
  input: {
    runId: number;
    sourceId: number;
    errorKind: FetchErrorKind;
    errorMessage: string;
    finishedAt: Date;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(fetchRuns)
      .set({
        status: 'failed',
        finishedAt: input.finishedAt,
        durationMs: sql`(extract(epoch from (${input.finishedAt.toISOString()}::timestamptz - ${fetchRuns.startedAt})) * 1000)::int`,
        errorKind: input.errorKind,
        errorMessage: input.errorMessage.slice(0, 2000),
      })
      .where(eq(fetchRuns.id, input.runId));

    const [source] = await tx
      .update(sources)
      .set({
        consecutiveFailures: sql`${sources.consecutiveFailures} + 1`,
        lastFetchedAt: input.finishedAt,
      })
      .where(eq(sources.id, input.sourceId))
      .returning({ consecutiveFailures: sources.consecutiveFailures });

    await tx
      .update(sources)
      .set({ health: healthAfterFailure(source!.consecutiveFailures) })
      .where(eq(sources.id, input.sourceId));
  });
}

export async function interruptRunningRuns(db: Database, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(fetchRuns)
      .set({ status: 'failed', finishedAt: now, errorMessage: 'worker 重启，运行被中断' })
      .where(eq(fetchRuns.status, 'running'))
      .returning({ sourceId: fetchRuns.sourceId });
    if (rows.length > 0) {
      await tx
        .update(sources)
        .set({ nextFetchAt: null })
        .where(inArray(sources.id, [...new Set(rows.map((row) => row.sourceId))]));
    }
    return rows.length;
  });
}

export interface RunFilter {
  sourceId?: number | undefined;
  status?: RunStatus | undefined;
  limit: number;
  offset: number;
}

export async function listFetchRuns(db: Database, filter: RunFilter) {
  const where = and(
    filter.sourceId === undefined ? undefined : eq(fetchRuns.sourceId, filter.sourceId),
    filter.status === undefined ? undefined : eq(fetchRuns.status, filter.status),
  );
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: fetchRuns.id,
        sourceId: fetchRuns.sourceId,
        sourceSlug: sources.slug,
        sourceName: sources.name,
        trigger: fetchRuns.trigger,
        status: fetchRuns.status,
        startedAt: fetchRuns.startedAt,
        durationMs: fetchRuns.durationMs,
        itemsFetched: fetchRuns.itemsFetched,
        itemsNew: fetchRuns.itemsNew,
        errorKind: fetchRuns.errorKind,
        errorMessage: fetchRuns.errorMessage,
      })
      .from(fetchRuns)
      .innerJoin(sources, eq(sources.id, fetchRuns.sourceId))
      .where(where)
      .orderBy(desc(fetchRuns.startedAt), desc(fetchRuns.id))
      .limit(filter.limit)
      .offset(filter.offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(fetchRuns)
      .where(where),
  ]);
  return { rows, total: total?.count ?? 0 };
}

export type FetchRunListRow = Awaited<ReturnType<typeof listFetchRuns>>['rows'][number];

import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from './client';
import { items, llmCalls, sources } from './schema';

export async function getPipelineStats(db: Database) {
  const [stages, failures, usage] = await Promise.all([
    db
      .select({ stage: items.stage, count: sql<number>`count(*)::int` })
      .from(items)
      .groupBy(items.stage),
    db
      .select({
        id: items.id,
        title: items.title,
        url: items.url,
        failedStage: items.failedStage,
        stageError: items.stageError,
        discoveredAt: items.discoveredAt,
        sourceName: sources.name,
        sourceSlug: sources.slug,
      })
      .from(items)
      .innerJoin(sources, eq(sources.id, items.sourceId))
      .where(eq(items.stage, 'failed'))
      .orderBy(desc(items.discoveredAt))
      .limit(20),
    db
      .select({
        purpose: llmCalls.purpose,
        model: llmCalls.model,
        calls: sql<number>`count(*)::int`,
        failed: sql<number>`count(*) filter (where ${llmCalls.status} = 'failed')::int`,
        promptTokens: sql<number>`coalesce(sum(${llmCalls.promptTokens}), 0)::int`,
        completionTokens: sql<number>`coalesce(sum(${llmCalls.completionTokens}), 0)::int`,
        avgMs: sql<number>`coalesce(avg(${llmCalls.durationMs}), 0)::int`,
      })
      .from(llmCalls)
      .where(sql`${llmCalls.createdAt} > now() - interval '24 hours'`)
      .groupBy(llmCalls.purpose, llmCalls.model)
      .orderBy(llmCalls.purpose),
  ]);
  return {
    stages: Object.fromEntries(stages.map((row) => [row.stage, row.count])) as Partial<
      Record<(typeof stages)[number]['stage'], number>
    >,
    failures,
    usage,
  };
}

export type PipelineStats = Awaited<ReturnType<typeof getPipelineStats>>;

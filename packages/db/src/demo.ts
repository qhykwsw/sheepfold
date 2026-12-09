import type { RunTrigger } from '@sheepfold/domain';
import { asc, desc, eq, gt, lt, ne, sql } from 'drizzle-orm';
import type { Database } from './client';
import { demoSyncRuns } from './schema';

export const DEMO_SYNC_STALE_HOURS = 3;
const RUN_RETENTION_DAYS = 30;

export type DemoSyncTableCounts = Record<string, { written: number; deleted: number }>;

export async function startDemoSyncRun(
  db: Database,
  input: { trigger: Extract<RunTrigger, 'schedule' | 'manual'>; startedAt: Date },
): Promise<number> {
  const [row] = await db.insert(demoSyncRuns).values(input).returning({ id: demoSyncRuns.id });
  return row!.id;
}

export async function finishDemoSyncRun(
  db: Database,
  runId: number,
  result:
    | { status: 'succeeded'; finishedAt: Date; tables: DemoSyncTableCounts }
    | { status: 'failed'; finishedAt: Date; errorMessage: string },
): Promise<void> {
  const counts = result.status === 'succeeded' ? Object.values(result.tables) : [];
  await db
    .update(demoSyncRuns)
    .set({
      status: result.status,
      finishedAt: result.finishedAt,
      durationMs: sql`(extract(epoch from (${result.finishedAt.toISOString()}::timestamptz - ${demoSyncRuns.startedAt})) * 1000)::int`,
      ...(result.status === 'succeeded'
        ? {
            tables: result.tables,
            rowsWritten: counts.reduce((total, table) => total + table.written, 0),
            rowsDeleted: counts.reduce((total, table) => total + table.deleted, 0),
          }
        : { errorMessage: result.errorMessage.slice(0, 2000) }),
    })
    .where(eq(demoSyncRuns.id, runId));
  await db
    .delete(demoSyncRuns)
    .where(
      lt(
        demoSyncRuns.startedAt,
        new Date(result.finishedAt.getTime() - RUN_RETENTION_DAYS * 86_400_000),
      ),
    );
}

export async function interruptRunningDemoSyncRuns(db: Database, now: Date): Promise<number> {
  const rows = await db
    .update(demoSyncRuns)
    .set({ status: 'failed', finishedAt: now, errorMessage: 'worker 重启，同步被中断' })
    .where(eq(demoSyncRuns.status, 'running'))
    .returning({ id: demoSyncRuns.id });
  return rows.length;
}

export async function latestDemoSyncRunId(db: Database): Promise<number> {
  const [row] = await db
    .select({ id: demoSyncRuns.id })
    .from(demoSyncRuns)
    .orderBy(desc(demoSyncRuns.id))
    .limit(1);
  return row?.id ?? 0;
}

export async function nextDemoSyncRun(db: Database, afterId: number) {
  const [row] = await db
    .select()
    .from(demoSyncRuns)
    .where(gt(demoSyncRuns.id, afterId))
    .orderBy(asc(demoSyncRuns.id))
    .limit(1);
  return row;
}

export type DemoSyncRun = NonNullable<Awaited<ReturnType<typeof nextDemoSyncRun>>>;

export type DemoSyncHealth =
  | { state: 'ok' }
  | { state: 'idle' }
  | { state: 'failed'; failedAt: Date; message: string; lastSucceededAt: Date | null }
  | { state: 'stale'; lastSucceededAt: Date | null };

export async function getDemoSyncHealth(db: Database, now: Date): Promise<DemoSyncHealth> {
  const [[finished], [span]] = await Promise.all([
    db
      .select({
        status: demoSyncRuns.status,
        finishedAt: demoSyncRuns.finishedAt,
        errorMessage: demoSyncRuns.errorMessage,
      })
      .from(demoSyncRuns)
      .where(ne(demoSyncRuns.status, 'running'))
      .orderBy(desc(demoSyncRuns.id))
      .limit(1),
    db
      .select({
        firstStartedAt: sql<Date | null>`min(${demoSyncRuns.startedAt})`.mapWith(
          demoSyncRuns.startedAt,
        ),
        lastSucceededAt:
          sql<Date | null>`max(${demoSyncRuns.finishedAt}) filter (where ${demoSyncRuns.status} = 'succeeded')`.mapWith(
            demoSyncRuns.startedAt,
          ),
      })
      .from(demoSyncRuns),
  ]);
  const firstStartedAt = span?.firstStartedAt ?? null;
  const lastSucceededAt = span?.lastSucceededAt ?? null;
  if (!firstStartedAt) return { state: 'idle' };
  if (finished?.status === 'failed') {
    return {
      state: 'failed',
      failedAt: finished.finishedAt ?? now,
      message: finished.errorMessage ?? '',
      lastSucceededAt,
    };
  }
  const since = lastSucceededAt ?? firstStartedAt;
  if (now.getTime() - since.getTime() > DEMO_SYNC_STALE_HOURS * 3_600_000) {
    return { state: 'stale', lastSucceededAt };
  }
  return { state: 'ok' };
}

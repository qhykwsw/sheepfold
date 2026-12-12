import {
  agentRepairable,
  REPAIR_AFTER_FAILING_HOURS,
  REPAIR_COOLDOWN_HOURS,
  type AgentRunStatus,
  type AgentTaskKind,
} from '@sheepfold/domain';
import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from './client';
import { agentActions, agentRuns, fetchRuns, sourceConfigs, sources } from './schema';

export async function startAgentRun(
  db: Database,
  run: {
    kind: AgentTaskKind;
    subject: string | null;
    executor: string;
    model: string;
    startedAt: Date;
  },
): Promise<number> {
  const [row] = await db.insert(agentRuns).values(run).returning({ id: agentRuns.id });
  return row!.id;
}

export async function updateAgentRun(
  db: Database,
  runId: number,
  fields: Partial<{
    status: AgentRunStatus;
    outcome: string | null;
    summary: string | null;
    branch: string | null;
    tokens: number | null;
    log: string | null;
    error: string | null;
    finishedAt: Date;
  }>,
): Promise<void> {
  // Postgres 的文本存不了 NUL，命令输出里的二进制（如 gzip 响应）常带，写入前去掉
  const clean = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      typeof value === 'string' ? value.replaceAll('\u0000', '') : value,
    ]),
  ) as typeof fields;
  await db.update(agentRuns).set(clean).where(eq(agentRuns.id, runId));
}

export async function interruptRunningAgentRuns(db: Database, now: Date): Promise<number> {
  const rows = await db
    .update(agentRuns)
    .set({ status: 'failed', error: 'agent-runner 重启，运行被中断', finishedAt: now })
    .where(eq(agentRuns.status, 'running'))
    .returning({ id: agentRuns.id });
  return rows.length;
}

export async function recordAgentAction(
  db: Database,
  action: typeof agentActions.$inferInsert,
): Promise<void> {
  await db.insert(agentActions).values(action);
}

export async function listAgentActions(db: Database, runId: number) {
  return db
    .select()
    .from(agentActions)
    .where(eq(agentActions.runId, runId))
    .orderBy(agentActions.createdAt);
}

export async function countAgentActionsSince(
  db: Database,
  action: string,
  subject: string,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(agentActions)
    .where(
      and(
        eq(agentActions.action, action),
        eq(agentActions.subject, subject),
        gte(agentActions.createdAt, since),
      ),
    );
  return row?.n ?? 0;
}

export async function listSourcesNeedingRepair(db: Database, now: Date): Promise<string[]> {
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const rows = await db
    .select({ slug: sources.slug, spec: sourceConfigs.spec })
    .from(sources)
    .innerJoin(sourceConfigs, eq(sourceConfigs.id, sources.currentConfigId))
    .where(
      and(
        eq(sources.enabled, true),
        eq(sources.health, 'broken'),
        sql`not exists (
          select 1 from ${agentRuns}
          where ${agentRuns.kind} = 'repair_source'
            and ${agentRuns.subject} = ${sources.slug}
            and ${agentRuns.startedAt} >= ${hoursAgo(REPAIR_COOLDOWN_HOURS)}::timestamptz
        )`,
        sql`exists (
          select 1 from ${fetchRuns}
          where ${fetchRuns.sourceId} = ${sources.id}
            and ${fetchRuns.status} = 'failed'
            and ${fetchRuns.startedAt} > coalesce(${sources.lastSucceededAt}, '-infinity')
            and ${fetchRuns.startedAt} <= ${hoursAgo(REPAIR_AFTER_FAILING_HOURS)}::timestamptz
        )`,
      ),
    );
  return rows.filter((row) => agentRepairable(row.spec)).map((row) => row.slug);
}

export async function listAgentRuns(
  db: Database,
  filter: { kind?: AgentTaskKind | undefined; limit: number; offset: number },
) {
  const where = filter.kind ? eq(agentRuns.kind, filter.kind) : undefined;
  // 先按运行聚合再关联；单表查询的 select 列表里 drizzle 不带表名，相关子查询会认错列
  const counts = db
    .select({ runId: agentActions.runId, actions: sql<number>`count(*)::int`.as('actions') })
    .from(agentActions)
    .groupBy(agentActions.runId)
    .as('counts');
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: agentRuns.id,
        kind: agentRuns.kind,
        subject: agentRuns.subject,
        status: agentRuns.status,
        outcome: agentRuns.outcome,
        summary: agentRuns.summary,
        model: agentRuns.model,
        tokens: agentRuns.tokens,
        startedAt: agentRuns.startedAt,
        finishedAt: agentRuns.finishedAt,
        actions: sql<number>`coalesce(${counts.actions}, 0)`.mapWith(Number),
      })
      .from(agentRuns)
      .leftJoin(counts, eq(counts.runId, agentRuns.id))
      .where(where)
      .orderBy(desc(agentRuns.startedAt))
      .limit(filter.limit)
      .offset(filter.offset),
    db.select({ count: count() }).from(agentRuns).where(where),
  ]);
  return { rows, total: total?.count ?? 0 };
}

export type AgentRunRow = Awaited<ReturnType<typeof listAgentRuns>>['rows'][number];

export async function getAgentRun(db: Database, runId: number) {
  const [run] = await db.select().from(agentRuns).where(eq(agentRuns.id, runId));
  if (!run) return undefined;
  return { run, actions: await listAgentActions(db, runId) };
}

export type AgentRunDetail = NonNullable<Awaited<ReturnType<typeof getAgentRun>>>;

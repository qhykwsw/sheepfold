import { GATEWAY_FAILURE_PREFIX } from '@sheepfold/domain';
import type { AgentRunStatus, AgentTaskKind, RunStatus, SourceHealth } from '@sheepfold/domain';
import { sql, type SQL } from 'drizzle-orm';
import type { Database } from './client';

async function select<T extends Record<string, unknown>>(db: Database, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

/** db.execute 拿到的时刻是字符串（drizzle 给 node-postgres 换了时间类型的解析），这里换回 Date */
const toDate = (value: unknown): Date | null =>
  value === null || value === undefined ? null : new Date(value as string | Date);

const bjDay = (column: SQL) =>
  sql`to_char((${column} at time zone 'Asia/Shanghai')::date, 'YYYY-MM-DD')`;

const GATEWAY_ERROR = `${GATEWAY_FAILURE_PREFIX}%`;

export async function getLatestActivity(db: Database) {
  const [row] = await select<{ fetchAt: Date | null; itemAt: Date | null }>(
    db,
    sql`select (select max(started_at) from fetch_runs) as "fetchAt",
               (select max(discovered_at) from items) as "itemAt"`,
  );
  return { fetchAt: toDate(row?.fetchAt), itemAt: toDate(row?.itemAt) };
}

export async function listIntakeByDomain(db: Database, from: Date) {
  return select<{ day: string; category: string; items: number }>(
    db,
    sql`select ${bjDay(sql`discovered_at`)} as day,
          case when item_domains is null or cardinality(item_domains) = 0 then '_none'
               when cardinality(item_domains) > 1 then '_multi'
               else item_domains[1] end as category,
          count(*)::int as items
        from items where discovered_at >= ${from} group by 1, 2 order by 1`,
  );
}

export interface PipelineDay {
  day: string;
  done: number;
  p50Minutes: number | null;
  skipped: number;
  failed: number;
  llmCalls: number;
  llmFailed: number;
}

export async function listPipelineDaily(db: Database, from: Date): Promise<PipelineDay[]> {
  const [done, skipped, failed, llm] = await Promise.all([
    select<{ day: string; n: number; p50: number | null }>(
      db,
      sql`select ${bjDay(sql`processed_at`)} as day, count(*)::int as n,
            (percentile_cont(0.5) within group (order by extract(epoch from processed_at - discovered_at)) / 60)::float as p50
          from items where processed_at >= ${from} and stage = 'done' group by 1`,
    ),
    select<{ day: string; n: number }>(
      db,
      sql`select ${bjDay(sql`discovered_at`)} as day, count(*)::int as n
          from items where discovered_at >= ${from} and stage = 'skipped' group by 1`,
    ),
    select<{ day: string; n: number }>(
      db,
      sql`select ${bjDay(sql`updated_at`)} as day, count(*)::int as n
          from items where updated_at >= ${from} and stage = 'failed' group by 1`,
    ),
    select<{ day: string; n: number; f: number }>(
      db,
      sql`select ${bjDay(sql`created_at`)} as day, count(*)::int as n,
            count(*) filter (where status = 'failed')::int as f
          from llm_calls where created_at >= ${from} group by 1`,
    ),
  ]);
  const days = [...new Set([...done, ...skipped, ...failed, ...llm].map((row) => row.day))].sort();
  return days.map((day) => {
    const d = done.find((row) => row.day === day);
    const l = llm.find((row) => row.day === day);
    return {
      day,
      done: d?.n ?? 0,
      p50Minutes: d?.p50 ?? null,
      skipped: skipped.find((row) => row.day === day)?.n ?? 0,
      failed: failed.find((row) => row.day === day)?.n ?? 0,
      llmCalls: l?.n ?? 0,
      llmFailed: l?.f ?? 0,
    };
  });
}

export async function getPipelineBacklog(db: Database, now: Date) {
  const [row] = await select<{
    extract: number;
    enrich: number;
    embed: number;
    oldestAt: Date | null;
    failedLastDay: number;
    failedTotal: number;
  }>(
    db,
    sql`select count(*) filter (where stage = 'extract')::int as extract,
          count(*) filter (where stage = 'enrich')::int as enrich,
          count(*) filter (where stage = 'embed')::int as embed,
          min(discovered_at) filter (where stage in ('extract', 'enrich', 'embed')) as "oldestAt",
          count(*) filter (where stage = 'failed' and updated_at > ${new Date(now.getTime() - 86_400_000)})::int as "failedLastDay",
          count(*) filter (where stage = 'failed')::int as "failedTotal"
        from items where stage in ('extract', 'enrich', 'embed', 'failed')`,
  );
  return { ...row!, oldestAt: toDate(row!.oldestAt) };
}

export async function getGatewayHealth(db: Database, now: Date) {
  const [row] = await select<{
    callsLastHour: number;
    gatewayFailuresLastHour: number;
    lastSucceededAt: Date | null;
    gatewayFailuresLastDay: number;
    lastGatewayFailureAt: Date | null;
  }>(
    db,
    sql`select count(*) filter (where created_at > ${new Date(now.getTime() - 3_600_000)})::int as "callsLastHour",
          count(*) filter (where created_at > ${new Date(now.getTime() - 3_600_000)}
            and status = 'failed' and error like ${GATEWAY_ERROR})::int as "gatewayFailuresLastHour",
          max(created_at) filter (where status = 'succeeded') as "lastSucceededAt",
          count(*) filter (where status = 'failed' and error like ${GATEWAY_ERROR})::int as "gatewayFailuresLastDay",
          max(created_at) filter (where status = 'failed' and error like ${GATEWAY_ERROR}) as "lastGatewayFailureAt"
        from llm_calls where created_at > ${new Date(now.getTime() - 86_400_000)}`,
  );
  return {
    ...row!,
    lastSucceededAt: toDate(row!.lastSucceededAt),
    lastGatewayFailureAt: toDate(row!.lastGatewayFailureAt),
  };
}

export async function countTodaySoFar(
  db: Database,
  range: { todayStart: Date; yesterdayStart: Date; now: Date },
) {
  const sameTime = new Date(range.now.getTime() - 86_400_000);
  const [[items], [events]] = await Promise.all([
    select<{ today: number; yesterday: number }>(
      db,
      sql`select count(*) filter (where discovered_at >= ${range.todayStart})::int as today,
            count(*) filter (where discovered_at < ${sameTime})::int as yesterday
          from items where discovered_at >= ${range.yesterdayStart}`,
    ),
    select<{ today: number; yesterday: number }>(
      db,
      sql`select count(*) filter (where created_at >= ${range.todayStart})::int as today,
            count(*) filter (where created_at < ${sameTime})::int as yesterday
          from events where created_at >= ${range.yesterdayStart}`,
    ),
  ]);
  return { items: items!, events: events! };
}

export async function listDailyEventCounts(db: Database, from: Date) {
  return select<{ day: string; events: number }>(
    db,
    sql`select ${bjDay(sql`created_at`)} as day, count(*)::int as events
        from events where created_at >= ${from} group by 1 order by 1`,
  );
}

export async function listFetchDaily(db: Database, from: Date, sourceId?: number) {
  return select<{ day: string } & Record<RunStatus, number>>(
    db,
    sql`select ${bjDay(sql`started_at`)} as day,
          count(*) filter (where status = 'succeeded')::int as succeeded,
          count(*) filter (where status = 'failed')::int as failed,
          count(*) filter (where status = 'running')::int as running
        from fetch_runs
        where started_at >= ${from} ${sourceId === undefined ? sql`` : sql`and source_id = ${sourceId}`}
        group by 1 order by 1`,
  );
}

export async function listAgentDaily(db: Database, from: Date) {
  return select<{
    kind: AgentTaskKind;
    day: string;
    runs: number;
    succeeded: number;
    failed: number;
    running: number;
    lastStatus: AgentRunStatus;
    lastId: number;
    lastSummary: string | null;
  }>(
    db,
    sql`select kind, ${bjDay(sql`started_at`)} as day, count(*)::int as runs,
          count(*) filter (where status = 'succeeded')::int as succeeded,
          count(*) filter (where status = 'failed')::int as failed,
          count(*) filter (where status = 'running')::int as running,
          (array_agg(status::text order by started_at desc))[1] as "lastStatus",
          (array_agg(id order by started_at desc))[1] as "lastId",
          (array_agg(coalesce(error, summary) order by started_at desc))[1] as "lastSummary"
        from agent_runs where started_at >= ${from} group by 1, 2`,
  );
}

export async function listLatestAgentRunByKind(db: Database) {
  const rows = await select<{
    kind: AgentTaskKind;
    id: number;
    status: AgentRunStatus;
    startedAt: Date;
    error: string | null;
  }>(
    db,
    sql`select distinct on (kind) kind, id, status::text as status, started_at as "startedAt", error
        from agent_runs where status <> 'running' order by kind, started_at desc`,
  );
  return rows.map((row) => ({ ...row, startedAt: toDate(row.startedAt)! }));
}

export async function listAgentRunErrors(db: Database, ids: readonly number[]) {
  if (ids.length === 0) return [];
  return select<{ id: number; error: string | null }>(
    db,
    sql`select id, error from agent_runs where id = any(${sql.param([...ids])}::int[])`,
  );
}

export async function listQueueSchedules(db: Database) {
  return select<{ name: string; key: string; cron: string }>(
    db,
    sql`select name, key, cron from pgboss.schedule order by name, key`,
  );
}

export async function listQueueJobs(db: Database, names: readonly string[], from: Date) {
  const rows = await select<{
    name: string;
    task: string;
    state: 'completed' | 'failed' | 'active';
    day: string;
    at: Date | null;
    message: string | null;
  }>(
    db,
    sql`select name, coalesce(data->>'column', data->>'task', '') as task, state::text as state,
          ${bjDay(sql`coalesce(completed_on, started_on, created_on)`)} as day,
          coalesce(completed_on, started_on) as at,
          case when state = 'failed'
            then coalesce(output->>'message', output->>'value', split_part(output->>'stack', E'\\n', 1))
          end as message
        from pgboss.job
        where name = any(${sql.param([...names])}::text[])
          and state in ('completed', 'failed', 'active')
          and coalesce(completed_on, started_on, created_on) >= ${from}`,
  );
  return rows.map((row) => ({ ...row, at: toDate(row.at) }));
}

export async function getXTimelineSource(db: Database) {
  const [row] = await select<{
    slug: string;
    name: string;
    health: SourceHealth;
    consecutiveFailures: number;
    lastSucceededAt: Date | null;
  }>(
    db,
    sql`select s.slug, s.name, s.health::text as health, s.consecutive_failures as "consecutiveFailures",
          s.last_succeeded_at as "lastSucceededAt"
        from sources s join source_configs c on c.id = s.current_config_id
        where s.enabled and c.spec->>'route' like '/twitter/home%'
        order by s.id limit 1`,
  );
  return row ? { ...row, lastSucceededAt: toDate(row.lastSucceededAt) } : undefined;
}

export async function getWechatSourceStats(db: Database) {
  const [row] = await select<{ sources: number; healthy: number; latestItemAt: Date | null }>(
    db,
    sql`select count(*)::int as sources,
          count(*) filter (where s.health = 'healthy')::int as healthy,
          (select max(i.discovered_at) from items i
             join sources s2 on s2.id = i.source_id
             join source_configs c2 on c2.id = s2.current_config_id
           where c2.spec->>'kind' = 'wechat') as "latestItemAt"
        from sources s join source_configs c on c.id = s.current_config_id
        where s.enabled and c.spec->>'kind' = 'wechat'`,
  );
  return {
    sources: row?.sources ?? 0,
    healthy: row?.healthy ?? 0,
    latestItemAt: toDate(row?.latestItemAt),
  };
}

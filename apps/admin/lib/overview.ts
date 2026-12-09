import {
  countTodaySoFar,
  getDailyBriefEdition,
  getEventStats,
  getHealthSummary,
  listAgentRunErrors,
  listAgentRuns,
  listDailyEventCounts,
  listDomains,
  listFetchDaily,
  listIntakeByDomain,
  listPipelineDaily,
  type Database,
  type PipelineDay,
} from '@sheepfold/db';
import { AGENT_OUTCOME_LABELS, AGENT_TASK_LABELS, dayRange, shiftDay } from '@sheepfold/domain';
import { dayOf } from './format';

export interface DayValue {
  day: string;
  value: number;
}

export interface IntakeDay {
  day: string;
  total: number;
  counts: Record<string, number>;
}

export interface RecentAgentRun {
  id: number;
  label: string;
  subject: string | null;
  status: 'running' | 'succeeded' | 'failed';
  outcome: string | null;
  text: string | null;
  startedAt: Date;
  durationMs: number | null;
}

const BRIEF_HOURS = [10, 12, 14, 16, 18, 20, 22];

const hourOf = (date: Date) =>
  Number(
    date.toLocaleString('en-US', { timeZone: 'Asia/Shanghai', hour: 'numeric', hour12: false }),
  );

export const lastDays = (today: string, n: number) =>
  Array.from({ length: n }, (_, i) => shiftDay(today, i - (n - 1)));

export function fillDays<T extends { day: string }>(
  days: string[],
  rows: T[],
  empty: (day: string) => T,
): T[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return days.map((day) => byDay.get(day) ?? empty(day));
}

export const emptyPipelineDay = (day: string): PipelineDay => ({
  day,
  done: 0,
  p50Minutes: null,
  skipped: 0,
  failed: 0,
  llmCalls: 0,
  llmFailed: 0,
});

export async function loadOverview(db: Database, now: Date) {
  const today = dayOf(now);
  const month = lastDays(today, 30);
  const fortnight = lastDays(today, 14);
  const todayStart = dayRange(today).from;
  const fortnightStart = dayRange(fortnight[0]!).from;

  const [
    domainRows,
    intakeRows,
    pipelineRows,
    eventStats,
    counts,
    eventDays,
    fetchDays,
    summary,
    briefToday,
    agentRuns,
  ] = await Promise.all([
    listDomains(db),
    listIntakeByDomain(db, dayRange(month[0]!).from),
    listPipelineDaily(db, fortnightStart),
    getEventStats(db, now),
    countTodaySoFar(db, { todayStart, yesterdayStart: dayRange(shiftDay(today, -1)).from, now }),
    listDailyEventCounts(db, fortnightStart),
    listFetchDaily(db, fortnightStart),
    getHealthSummary(db),
    getDailyBriefEdition(db, today),
    listAgentRuns(db, { limit: 8, offset: 0 }),
  ]);
  const errors = new Map(
    (
      await listAgentRunErrors(
        db,
        agentRuns.rows.filter((run) => run.status === 'failed').map((run) => run.id),
      )
    ).map((row) => [row.id, row.error]),
  );

  const domains = [
    ...domainRows.map((domain) => ({ key: domain.slug, label: domain.name })),
    { key: '_multi', label: '跨领域' },
    { key: '_none', label: '无领域' },
  ];
  const intake: IntakeDay[] = month.map((day) => {
    const counts: Record<string, number> = Object.fromEntries(domains.map((d) => [d.key, 0]));
    let total = 0;
    for (const row of intakeRows.filter((r) => r.day === day)) {
      const key = row.category in counts ? row.category : '_none';
      counts[key] = (counts[key] ?? 0) + row.items;
      total += row.items;
    }
    return { day, total, counts };
  });

  const edition =
    briefToday && !briefToday.final
      ? BRIEF_HOURS.indexOf(hourOf(briefToday.coversUntil)) + 1 || null
      : null;
  const nextHour = BRIEF_HOURS.find((hour) => hour > hourOf(now));
  const nextAt =
    nextHour !== undefined && !briefToday?.final
      ? new Date(todayStart.getTime() + nextHour * 3_600_000)
      : null;

  const eventsByDay = fillDays(fortnight, eventDays, (day) => ({ day, events: 0 }));
  const fetchByDay = fillDays(fortnight, fetchDays, (day) => ({
    day,
    succeeded: 0,
    failed: 0,
    running: 0,
  }));

  return {
    today,
    domains,
    intake,
    pipeline: fillDays(fortnight, pipelineRows, emptyPipelineDay),
    unclustered: eventStats.unclustered,
    kpi: {
      items: {
        today: counts.items.today,
        yesterday: counts.items.yesterday,
        spark: intake.slice(-14).map((d): DayValue => ({ day: d.day, value: d.total })),
      },
      events: {
        today: counts.events.today,
        yesterday: counts.events.yesterday,
        spark: eventsByDay.map((d): DayValue => ({ day: d.day, value: d.events })),
      },
      brief: {
        edition,
        editions: BRIEF_HOURS.length,
        final: briefToday?.final ?? false,
        coversUntil: briefToday?.coversUntil ?? null,
        entries: briefToday?.entries.length ?? 0,
        nextAt,
      },
      sources: {
        ...summary.sources,
        spark: fetchByDay.map((d): DayValue => {
          const total = d.succeeded + d.failed;
          return { day: d.day, value: total > 0 ? d.succeeded / total : 0 };
        }),
      },
    },
    agent: agentRuns.rows.map((run): RecentAgentRun => ({
      id: run.id,
      label: AGENT_TASK_LABELS[run.kind],
      subject: run.subject,
      status: run.status,
      outcome: run.outcome ? (AGENT_OUTCOME_LABELS[run.outcome] ?? run.outcome) : null,
      text: run.status === 'failed' ? (errors.get(run.id) ?? null) : run.summary,
      startedAt: run.startedAt,
      durationMs: run.finishedAt ? run.finishedAt.getTime() - run.startedAt.getTime() : null,
    })),
  };
}

export type OverviewData = Awaited<ReturnType<typeof loadOverview>>;

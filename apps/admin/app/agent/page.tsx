import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import { cn } from '@sheepfold/ui/lib/utils';
import {
  getAgentRun,
  listAgentDaily,
  listAgentRunErrors,
  listAgentRuns,
  listQueueSchedules,
} from '@sheepfold/db';
import {
  AGENT_OUTCOME_LABELS,
  AGENT_TASK_KINDS,
  AGENT_TASK_LABELS,
  dayRange,
  PC_PART_BROWSE_SLOTS,
  type AgentTaskKind,
} from '@sheepfold/domain';
import { cadenceOf, SCHEDULES, type Schedule } from '@sheepfold/queue';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AgentKindFilter } from '@/components/agent-filter';
import { AgentRunDetail } from '@/components/agent-run-detail';
import { DetailSheet } from '@/components/console/detail-sheet';
import { PageShell } from '@/components/console/page-shell';
import { Pager } from '@/components/console/pager';
import { Empty, Panel, PanelHead } from '@/components/console/panel';
import { StatusGrid, StatusGridLegend, type GridRow } from '@/components/console/status-grid';
import { ReviewEventsButton } from '@/components/source-actions';
import { RunStatusPill } from '@/components/status';
import { dayOf, duration, stamp } from '@/lib/format';
import { resolveClock } from '@/lib/now';
import { lastDays } from '@/lib/overview';
import { getDb } from '@/lib/server';
import type { CellState } from '@/lib/tone';

export const metadata: Metadata = { title: 'Agent 记录' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;

export default async function AgentRunsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; kind?: string; run?: string }>;
}) {
  const db = getDb();
  const params = await searchParams;
  const kind = AGENT_TASK_KINDS.includes(params.kind as AgentTaskKind)
    ? (params.kind as AgentTaskKind)
    : undefined;
  const page = Math.max(1, Number(params.page) || 1);
  const runId = Number(params.run);
  const selected = Number.isInteger(runId) && runId > 0 ? runId : null;

  const clock = await resolveClock(db);
  const today = dayOf(clock.now);
  const fortnight = lastDays(today, 14);
  const [daily, schedules, { rows, total }, detail] = await Promise.all([
    listAgentDaily(db, dayRange(fortnight[0]!).from),
    listQueueSchedules(db),
    listAgentRuns(db, { kind, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    selected ? getAgentRun(db, selected) : undefined,
  ]);
  const errors = new Map(
    (
      await listAgentRunErrors(
        db,
        rows.filter((run) => run.status === 'failed').map((run) => run.id),
      )
    ).map((row) => [row.id, row.error]),
  );

  const href = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams();
    if (kind) next.set('kind', kind);
    if (page > 1) next.set('page', String(page));
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    return query ? `/agent?${query}` : '/agent';
  };

  // 读库里实际注册的定时任务：没配联网接口时 AI 比赛收录和配件型号维护不注册
  const scheduleOf = (schedule: Schedule) =>
    cadenceOf(schedules.find((s) => s.name === schedule.queue && s.key === schedule.key)?.cron);
  const cadence: Record<AgentTaskKind, string> = {
    repair_source: '有失效信源时每小时',
    review_events: scheduleOf(SCHEDULES.reviewEvents),
    maintain_topics: scheduleOf(SCHEDULES.maintainTopics),
    write_trend: scheduleOf(SCHEDULES.trendSweep),
    find_competitions: scheduleOf(SCHEDULES.findCompetitions),
    maintain_pc_parts: scheduleOf(SCHEDULES.pcPartSweep)
      ? `${scheduleOf(SCHEDULES.pcPartSweep)}，有型号缺商品或周日才跑`
      : '',
    browse_pc_parts: scheduleOf(SCHEDULES.pcPartBrowse)
      ? `每天 ${PC_PART_BROWSE_SLOTS.length} 场，按时段`
      : '',
  };
  const grid: GridRow[] = AGENT_TASK_KINDS.map((task) => ({
    key: task,
    label: AGENT_TASK_LABELS[task],
    sub: cadence[task] || undefined,
    cells: fortnight.map((day) => {
      const row = daily.find((r) => r.kind === task && r.day === day);
      let state: CellState = null;
      if (row) {
        if (row.lastStatus === 'running') state = 'running';
        else if (row.failed === 0) state = 'ok';
        else if (row.succeeded === 0 || row.lastStatus === 'failed') state = 'failed';
        else state = 'mixed';
      }
      return {
        day,
        state,
        runs: row?.runs ?? 0,
        text: row?.lastSummary,
        href: row ? href({ run: String(row.lastId) }) : undefined,
      };
    }),
  }));
  const selectedRun = detail?.run;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <PageShell
      title="Agent 记录"
      desc="判断类的工作交给 agent：失效信源每小时修一次，每天维护话题、巡检事件、收录 AI 比赛，每周写趋势解读、维护配件型号。点格子或一行看汇报、改动和执行记录"
      actions={<ReviewEventsButton />}
    >
      <Panel>
        <PanelHead
          title={
            <>
              <span className="md:hidden">近 7 天</span>
              <span className="max-md:hidden">近 14 天</span>
            </>
          }
          sub="每种任务每天的结果，一格是那天最后一次运行；点格子看那一次"
        />
        <div className="mt-4">
          <StatusGrid rows={grid} days={fortnight} today={today} corner="任务和周期" />
        </div>
        <div className="mt-4 rule-dots pt-3.5">
          <StatusGridLegend />
        </div>
      </Panel>

      <Panel flush className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b-2 border-foreground px-4 py-3 max-md:px-3">
          <AgentKindFilter />
          <span className="ml-auto text-xs text-muted-foreground">点一行看详情</span>
        </div>
        {rows.length === 0 ? (
          <Empty>还没有 agent 运行记录</Empty>
        ) : (
          <>
            <Table className="max-md:hidden">
              <TableHeader>
                <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
                  <TableHead className="pl-5">开始</TableHead>
                  <TableHead>任务</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>结果</TableHead>
                  <TableHead>说明</TableHead>
                  <TableHead className="text-right">改动</TableHead>
                  <TableHead className="pr-5 text-right">耗时</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((run) => {
                  const text = run.status === 'failed' ? errors.get(run.id) : run.summary;
                  return (
                    <TableRow
                      key={run.id}
                      data-state={run.id === selected ? 'selected' : undefined}
                      className="relative data-[state=selected]:bg-wash [&>td]:py-2"
                    >
                      <TableCell className="pl-5 font-mono text-xs text-muted-foreground tabular-nums">
                        <Link
                          href={href({ run: String(run.id) })}
                          scroll={false}
                          className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                        >
                          {stamp(run.startedAt, today)}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {AGENT_TASK_LABELS[run.kind]}
                        {run.subject ? (
                          <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                            {run.subject}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <RunStatusPill status={run.status} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {run.outcome ? (AGENT_OUTCOME_LABELS[run.outcome] ?? run.outcome) : '—'}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'max-w-[28rem] truncate',
                          run.status === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                        )}
                        title={text ?? undefined}
                      >
                        {run.status === 'running' ? '还在跑' : (text ?? '—')}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {run.actions}
                      </TableCell>
                      <TableCell className="pr-5 text-right tabular-nums">
                        {run.finishedAt
                          ? duration(run.finishedAt.getTime() - run.startedAt.getTime())
                          : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ul className="[&>li+li]:rule-dots md:hidden">
              {rows.map((run) => {
                const text = run.status === 'failed' ? errors.get(run.id) : run.summary;
                return (
                  <li key={run.id} className={cn(run.id === selected && 'bg-wash')}>
                    <Link
                      href={href({ run: String(run.id) })}
                      scroll={false}
                      className="block px-3 py-2.5"
                    >
                      <p className="flex items-center gap-2">
                        <span className="font-medium">{AGENT_TASK_LABELS[run.kind]}</span>
                        {run.subject ? (
                          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                            {run.subject}
                          </span>
                        ) : null}
                        <span className="ml-auto">
                          <RunStatusPill status={run.status} />
                        </span>
                      </p>
                      <p
                        className={cn(
                          'mt-0.5 line-clamp-2 text-[13px]',
                          run.status === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                        )}
                      >
                        {run.status === 'running' ? '还在跑' : (text ?? '没有说明')}
                      </p>
                      <p className="mt-0.5 flex gap-3 text-xs text-subtle-foreground tabular-nums">
                        <span>{stamp(run.startedAt, today)}</span>
                        {run.finishedAt ? (
                          <span>
                            {duration(run.finishedAt.getTime() - run.startedAt.getTime())}
                          </span>
                        ) : null}
                        {run.actions > 0 ? <span>改动 {run.actions} 处</span> : null}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <Pager
          page={page}
          pageCount={pageCount}
          total={total}
          unit="次运行"
          href={(target) => href({ page: String(target), run: null })}
        />
      </Panel>

      <DetailSheet
        param="run"
        selected={selectedRun ? String(selectedRun.id) : null}
        title={
          selectedRun ? (
            <span className="flex flex-wrap items-center gap-2">
              {AGENT_TASK_LABELS[selectedRun.kind]}
              {selectedRun.subject ? (
                <span className="font-mono text-sm font-normal text-muted-foreground">
                  {selectedRun.subject}
                </span>
              ) : null}
            </span>
          ) : null
        }
        description={
          selectedRun ? (
            <span className="flex flex-wrap items-center gap-2">
              <RunStatusPill status={selectedRun.status} />
              <span className="font-mono tabular-nums">#{selectedRun.id}</span>
              <span>{stamp(selectedRun.startedAt, today)} 开始</span>
            </span>
          ) : null
        }
      >
        {detail ? <AgentRunDetail detail={detail} /> : null}
      </DetailSheet>
    </PageShell>
  );
}

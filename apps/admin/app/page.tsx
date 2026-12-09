import { cn } from '@sheepfold/ui/lib/utils';
import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { IntakeChart, PipelineChart } from '@/components/charts';
import { DayStrip } from '@/components/console/day-strip';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Empty, Panel, PanelHead, PanelLink } from '@/components/console/panel';
import { Pill, toneOf } from '@/components/console/pill';
import {
  DeltaPill,
  StatTile,
  TileChip,
  TileSpark,
  TileSteps,
} from '@/components/console/stat-tile';
import { StatusBand } from '@/components/console/status-band';
import { loadHealth } from '@/lib/checks';
import { resolveClock } from '@/lib/now';
import { COLUMN_TONE_WORD, type ColumnStatus } from '@/lib/columns';
import { ago, clock, dayOf, duration, int, md, minutes, stamp } from '@/lib/format';
import { loadOverview, type OverviewData } from '@/lib/overview';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '总览' };
export const dynamic = 'force-dynamic';

function Kpis({ data }: { data: OverviewData }) {
  const { items, events, brief, sources } = data.kpi;
  const healthPct = sources.enabled > 0 ? (sources.healthy / sources.enabled) * 100 : 0;
  const tile = 'col-span-6 xl:col-span-3';
  return (
    <>
      <StatTile
        hero
        className={tile}
        label="今天收录的条目"
        value={int(items.today)}
        spark={
          <TileSpark values={items.spark.map((d) => d.value)} title="近 14 天每天收录的条目" />
        }
        foot={
          <>
            <DeltaPill now={items.today} before={items.yesterday} />
            比昨天此时（{int(items.yesterday)}）
          </>
        }
      />
      <StatTile
        hero
        className={tile}
        label="今天新出的事件"
        value={int(events.today)}
        spark={
          <TileSpark values={events.spark.map((d) => d.value)} title="近 14 天每天新出的事件" />
        }
        foot={
          <>
            <DeltaPill now={events.today} before={events.yesterday} />
            比昨天此时（{int(events.yesterday)}）
          </>
        }
      />
      <StatTile
        hero
        className={tile}
        label="今天的每日简报"
        value={brief.edition ? `第 ${brief.edition} 版` : brief.final ? '终版' : '还没出'}
        spark={
          <TileSteps
            done={brief.edition ?? (brief.final ? brief.editions : 0)}
            total={brief.editions}
            label={`一天 ${brief.editions} 版，已出 ${brief.edition ?? 0} 版`}
          />
        }
        foot={
          brief.edition && brief.coversUntil ? (
            <>
              <TileChip>截至 {clock(brief.coversUntil)}</TileChip>
              {brief.entries} 个事件{brief.nextAt ? `，下一版 ${clock(brief.nextAt)}` : ''}
            </>
          ) : (
            '白天 10:00 到 22:00 每 2 小时一版'
          )
        }
      />
      <StatTile
        hero
        className={tile}
        label="在采信源里健康的"
        value={`${healthPct.toFixed(healthPct === 100 ? 0 : 1)}%`}
        spark={
          <TileSpark values={sources.spark.map((d) => d.value)} title="近 14 天每天的抓取成功率" />
        }
        foot={
          <>
            <TileChip>
              {sources.healthy} / {sources.enabled}
            </TileChip>
            {sources.broken > 0 ? (
              <span className="text-destructive">{sources.broken} 个失效</span>
            ) : sources.failing > 0 ? (
              `${sources.failing} 个失败中`
            ) : (
              '全部健康'
            )}
          </>
        }
      />
    </>
  );
}

function PipelinePanel({
  data,
  backlog,
  now,
}: {
  data: OverviewData;
  backlog: { extract: number; enrich: number; embed: number; oldestAt: Date | null };
  now: Date;
}) {
  const today = data.pipeline.at(-1)!;
  const oldest = backlog.oldestAt
    ? Math.round((now.getTime() - backlog.oldestAt.getTime()) / 60_000)
    : null;
  const tiles = [
    { label: '待取正文', value: backlog.extract },
    { label: '待分析与翻译', value: backlog.enrich },
    { label: '待向量化', value: backlog.embed },
    { label: '待归入事件', value: data.unclustered },
  ];
  return (
    <Panel className="col-span-12 xl:col-span-4">
      <PanelHead
        title="处理流程"
        sub={
          <>
            今天处理完{' '}
            <b className="font-semibold text-foreground tabular-nums">{int(today.done)}</b>{' '}
            条，中位耗时 {minutes(today.p50Minutes)}
          </>
        }
        right={<PanelLink href="/pipeline">看详情</PanelLink>}
      />
      <div className="mt-4 grid grid-cols-2 gap-2">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-[10px] border-2 border-foreground bg-lcd px-3 py-2.5"
          >
            <p className="text-xs font-bold">{tile.label}</p>
            <p className="pixel mt-1 text-xl font-bold tabular-nums">{int(tile.value)}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {oldest !== null ? `排队最久的等了 ${oldest} 分钟` : '没有排队的条目'}；近 14 天每天处理完
      </p>
      <PipelineChart days={data.pipeline} today={data.today} className="mt-2 h-32" />
    </Panel>
  );
}

const RUN_ICON = { succeeded: CircleCheck, failed: CircleX, running: LoaderCircle };
const RUN_TONE = {
  succeeded: 'text-ok',
  failed: 'text-destructive',
  running: 'text-warn animate-spin motion-reduce:animate-none',
};

function AgentPanel({ data, now }: { data: OverviewData; now: Date }) {
  return (
    <Panel className="col-span-12 xl:col-span-7">
      <PanelHead
        title="Agent 记录"
        sub="最近 8 次运行：修信源、巡检事件、维护话题、写趋势解读、收录比赛、维护配件型号"
        right={<PanelLink href="/agent">看全部</PanelLink>}
      />
      {data.agent.length === 0 ? (
        <Empty>还没有 agent 运行记录</Empty>
      ) : (
        <ol className="mt-2 [&>li+li]:rule-dots">
          {data.agent.map((run) => {
            const Icon = RUN_ICON[run.status];
            return (
              <li key={run.id}>
                <Link
                  href={`/agent?run=${run.id}`}
                  className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-foreground/[0.025] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <Icon className={cn('mt-0.5 size-4 shrink-0', RUN_TONE[run.status])} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{run.label}</span>
                      {run.subject ? (
                        <Pill className="max-w-40 truncate font-mono text-[11px]">
                          {run.subject}
                        </Pill>
                      ) : null}
                      {run.status === 'failed' ? (
                        <Pill tone="bad">失败</Pill>
                      ) : run.status === 'running' ? (
                        <Pill tone="warn">进行中</Pill>
                      ) : run.outcome ? (
                        <Pill tone="outline">{run.outcome}</Pill>
                      ) : null}
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 truncate text-[13px]',
                        run.status === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {run.status === 'running' ? '还在跑' : (run.text ?? '没有说明')}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs leading-5 text-subtle-foreground tabular-nums">
                    <p>{stamp(run.startedAt, data.today)}</p>
                    <p>
                      {run.status === 'running'
                        ? ago(run.startedAt, now)
                        : duration(run.durationMs)}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

function ColumnsPanel({ columns, now }: { columns: ColumnStatus[]; now: Date }) {
  const bad = columns.filter((c) => c.tone === 'bad').length;
  return (
    <Panel className="col-span-12 xl:col-span-5">
      <PanelHead
        title="专栏状态"
        sub={`${columns.length} 个专栏，看各自定时任务最近的结果${bad > 0 ? `，${bad} 个在失败` : ''}`}
        right={<PanelLink href="/columns">看全部</PanelLink>}
      />
      <ul className="mt-3 grid grid-flow-dense grid-cols-2 gap-2 max-md:grid-cols-1">
        {columns.map((column) => (
          <li
            key={column.key}
            className={cn(column.tone === 'bad' && 'col-span-2 max-md:col-span-1')}
          >
            <Link
              href={`/columns#${column.key}`}
              className={cn(
                'press block rounded-[12px] border-2 bg-card px-3 py-2.5 [--hard:2px]',
                column.tone === 'bad'
                  ? 'border-destructive shadow-[2px_2px_0_var(--destructive)]'
                  : 'border-foreground shadow-[2px_2px_0_var(--foreground)] hover:bg-wash',
              )}
            >
              <p className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-medium">{column.label}</span>
                <Pill tone={toneOf(column.tone)} className="h-[18px] px-1.5 text-[11px]">
                  {COLUMN_TONE_WORD[column.tone]}
                </Pill>
              </p>
              <p className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {column.lastOk ? `${ago(column.lastOk, now)}更新` : '7 天内没有成功过'}
                </span>
                <DayStrip strip={column.strip} />
              </p>
              {column.tone === 'bad' ? (
                <p className="mt-1 text-xs leading-relaxed text-destructive [overflow-wrap:anywhere]">
                  {column.note}
                </p>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default async function OverviewPage() {
  const db = getDb();
  const time = await resolveClock(db);
  const [health, data] = await Promise.all([loadHealth(db, time), loadOverview(db, time.now)]);
  const { now, snapshot } = health.clock;
  const monthTotal = data.intake.reduce((sum, d) => sum + d.total, 0);
  const realDomains = data.domains.filter((d) => !d.key.startsWith('_')).length;

  return (
    <PageShell
      title="总览"
      desc={`${realDomains} 个领域，${data.kpi.sources.enabled} 个在采信源，近 30 天收录 ${int(monthTotal)} 条`}
      banner={
        <StatusBand
          checks={health.checks}
          meta={
            <span>
              数据截至 {md(dayOf(health.clock.itemAt ?? now))} {clock(health.clock.itemAt ?? now)}
              {snapshot ? '（本机快照）' : ''}
            </span>
          }
        />
      }
    >
      <CardGrid>
        <Kpis data={data} />
        <Panel className="col-span-12 xl:col-span-8">
          <IntakeChart days={data.intake} domains={data.domains} today={data.today} />
        </Panel>
        <PipelinePanel data={data} backlog={health.backlog} now={now} />
        <AgentPanel data={data} now={now} />
        <ColumnsPanel columns={health.columns} now={now} />
      </CardGrid>
    </PageShell>
  );
}

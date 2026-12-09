import { cn } from '@sheepfold/ui/lib/utils';
import { LoaderCircle } from 'lucide-react';
import type { Metadata } from 'next';
import { DayStrip } from '@/components/console/day-strip';
import { PageShell } from '@/components/console/page-shell';
import { Panel, PanelHead } from '@/components/console/panel';
import { Pill, toneOf } from '@/components/console/pill';
import { COLUMN_TONE_WORD, loadColumnStatuses, type ColumnJob } from '@/lib/columns';
import { ago, dayOf, stamp } from '@/lib/format';
import { resolveClock } from '@/lib/now';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '专栏状态' };
export const dynamic = 'force-dynamic';

function JobRow({ job, now, today }: { job: ColumnJob; now: Date; today: string }) {
  const problem = job.tone === 'bad' || job.tone === 'warn';
  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-medium">{job.label}</span>
        {job.cadence ? <span className="text-xs text-subtle-foreground">{job.cadence}</span> : null}
        {job.running ? (
          <Pill tone="warn" className="h-[18px] px-1.5 text-[11px]">
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            正在跑
          </Pill>
        ) : null}
        <span className="ml-auto">
          <DayStrip strip={job.strip} />
        </span>
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span>
          最近成功{' '}
          {job.lastOk ? (
            <b className="font-mono font-medium text-foreground tabular-nums">
              {stamp(job.lastOk, today)}
            </b>
          ) : (
            '—'
          )}
          {job.lastOk ? `（${ago(job.lastOk, now)}）` : ''}
        </span>
        <span className="tabular-nums">
          7 天成功 <b className="font-mono font-medium text-foreground">{job.ok7}</b> 次
          {job.failed7 > 0 ? (
            <>
              ，失败 <b className="font-mono font-medium text-destructive">{job.failed7}</b> 次
            </>
          ) : null}
        </span>
      </p>
      {problem ? (
        <p
          className={cn(
            'mt-1 text-xs leading-relaxed [overflow-wrap:anywhere]',
            job.tone === 'bad' ? 'text-destructive' : 'text-warn',
          )}
        >
          {job.note}
        </p>
      ) : job.failMessage ? (
        <p className="mt-1 text-xs leading-relaxed text-subtle-foreground [overflow-wrap:anywhere]">
          7 天里失败过：{job.failMessage}
        </p>
      ) : null}
    </li>
  );
}

export default async function ColumnsPage() {
  const db = getDb();
  const { now } = await resolveClock(db);
  const today = dayOf(now);
  const columns = await loadColumnStatuses(db, now);
  const bad = columns.filter((c) => c.tone === 'bad').length;
  const warn = columns.filter((c) => c.tone === 'warn').length;

  return (
    <PageShell
      title="专栏状态"
      desc={`${columns.length} 个专栏各自的定时任务近 7 天的情况：周期、最近一次成功、成功和失败的次数，失败写原因。${
        bad + warn > 0
          ? `现在 ${[bad > 0 ? `${bad} 个在失败` : '', warn > 0 ? `${warn} 个要留意` : ''].filter(Boolean).join('，')}。`
          : '现在都正常。'
      }worker 重启打断的不算失败`}
    >
      <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
        {columns.map((column) => (
          <Panel
            key={column.key}
            id={column.key}
            className={cn(
              'mb-4 break-inside-avoid max-md:mb-3',
              column.tone === 'bad' &&
                'shadow-[0_0_0_1px_color-mix(in_oklch,var(--destructive)_30%,transparent),0_10px_28px_-16px_color-mix(in_oklch,var(--destructive)_30%,transparent)]',
            )}
          >
            <PanelHead
              title={column.label}
              sub={
                column.dataAt
                  ? `数据最近更新在 ${stamp(column.dataAt, today)}（${ago(column.dataAt, now)}）`
                  : column.lastOk
                    ? `最近一次成功在 ${stamp(column.lastOk, today)}`
                    : '7 天内没有成功过'
              }
              right={<Pill tone={toneOf(column.tone)}>{COLUMN_TONE_WORD[column.tone]}</Pill>}
            />
            <ul className="mt-3.5 [&>li]:rule-dots pt-3">
              {column.jobs.map((job) => (
                <JobRow key={job.label} job={job} now={now} today={today} />
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </PageShell>
  );
}

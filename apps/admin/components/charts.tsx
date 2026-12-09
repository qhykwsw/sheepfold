'use client';

import type { PipelineDay } from '@sheepfold/db';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  BandCursor,
  CHART_INITIAL_SIZE,
  ChartTooltip,
  dayTick,
  dayTitle,
  GRID_PROPS,
  ink,
  TipRow,
  TOOLTIP_PROPS,
  X_AXIS_PROPS,
  Y_AXIS_PROPS,
  type ChartTipProps,
} from '@/components/console/chart';
import { Dot } from '@/components/console/pill';
import { PanelHead } from '@/components/console/panel';
import { Segmented } from '@/components/console/segmented';
import { int, minutes } from '@/lib/format';
import type { IntakeDay } from '@/lib/overview';

function seriesColor(key: string, index: number): string {
  if (key === '_multi') return ink(30);
  if (key === '_none') return ink(14);
  return ink(Math.max(46, 82 - index * 22));
}

const RANGES = [
  { value: '30', label: '30 天' },
  { value: '14', label: '14 天' },
] as const;

export function IntakeChart({
  days,
  domains,
  today,
}: {
  days: IntakeDay[];
  domains: { key: string; label: string }[];
  today: string;
}) {
  const [range, setRange] = useState<'30' | '14'>('30');
  const rows = useMemo(
    () => days.slice(-Number(range)).map((d) => ({ day: d.day, total: d.total, ...d.counts })),
    [days, range],
  );
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const totals = Object.fromEntries(
    domains.map((d) => [
      d.key,
      days.slice(-Number(range)).reduce((sum, row) => sum + (row.counts[d.key] ?? 0), 0),
    ]),
  );

  return (
    <>
      <PanelHead
        title="每天收录的条目"
        sub={
          <>
            按领域堆叠，近 {range} 天共{' '}
            <b className="font-semibold text-foreground tabular-nums">{int(total)}</b>{' '}
            条，今天的还没过完
          </>
        }
        right={<Segmented options={RANGES} value={range} onChange={setRange} label="时间范围" />}
      />
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {domains.map((d, i) => (
          <li key={d.key} className="flex items-center gap-1.5">
            <Dot color={seriesColor(d.key, i)} />
            {d.label}
            <b className="font-semibold text-foreground tabular-nums">{int(totals[d.key] ?? 0)}</b>
          </li>
        ))}
      </ul>
      <div className="mt-3 h-64 max-md:h-52">
        <ResponsiveContainer width="100%" height="100%" initialDimension={CHART_INITIAL_SIZE}>
          <BarChart
            data={rows}
            margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
            barCategoryGap={range === '30' ? '22%' : '30%'}
          >
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="day" tickFormatter={dayTick(today)} {...X_AXIS_PROPS} />
            <YAxis {...Y_AXIS_PROPS} />
            <Tooltip
              {...TOOLTIP_PROPS}
              cursor={<BandCursor />}
              content={({
                active,
                payload,
              }: ChartTipProps<Record<string, number> & { day: string; total: number }>) => {
                const row = payload?.[0]?.payload;
                if (!active || !row) return null;
                return (
                  <ChartTooltip title={dayTitle(row.day, today)}>
                    {domains.map((d, i) => (
                      <TipRow
                        key={d.key}
                        color={seriesColor(d.key, i)}
                        label={d.label}
                        value={int(row[d.key] ?? 0)}
                      />
                    ))}
                    <TipRow strong label="合计" value={`${int(row.total)} 条`} />
                  </ChartTooltip>
                );
              }}
            />
            {domains.map((d, i) => (
              <Bar
                key={d.key}
                dataKey={d.key}
                stackId="intake"
                fill={seriesColor(d.key, i)}
                radius={i === domains.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

export function PipelineChart({
  days,
  today,
  className = 'h-32',
}: {
  days: PipelineDay[];
  today: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={CHART_INITIAL_SIZE}>
        <BarChart
          data={days}
          margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
          barCategoryGap="26%"
        >
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="day" tickFormatter={dayTick(today)} {...X_AXIS_PROPS} />
          <YAxis {...Y_AXIS_PROPS} tickCount={4} />
          <Tooltip
            {...TOOLTIP_PROPS}
            cursor={<BandCursor />}
            content={({ active, payload }: ChartTipProps<PipelineDay>) => {
              const row = payload?.[0]?.payload;
              if (!active || !row) return null;
              return (
                <ChartTooltip title={dayTitle(row.day, today)}>
                  <TipRow color={ink(70)} label="处理完" value={int(row.done)} />
                  <TipRow color="var(--destructive)" label="标为失败" value={int(row.failed)} />
                  <TipRow label="历史存档跳过" value={int(row.skipped)} />
                  <TipRow label="中位耗时" value={minutes(row.p50Minutes)} />
                  <TipRow
                    label="LLM 调用"
                    value={`${int(row.llmCalls)}${row.llmFailed > 0 ? `（失败 ${int(row.llmFailed)}）` : ''}`}
                  />
                </ChartTooltip>
              );
            }}
          />
          <Bar dataKey="done" stackId="p" fill={ink(70)} isAnimationActive={false} />
          <Bar
            dataKey="failed"
            stackId="p"
            fill="var(--destructive)"
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface FetchDay {
  day: string;
  succeeded: number;
  failed: number;
  running: number;
}

export function FetchChart({ days, today }: { days: FetchDay[]; today: string }) {
  return (
    <div className="h-56 max-md:h-44">
      <ResponsiveContainer width="100%" height="100%" initialDimension={CHART_INITIAL_SIZE}>
        <BarChart
          data={days}
          margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
          barCategoryGap="28%"
        >
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="day" tickFormatter={dayTick(today)} {...X_AXIS_PROPS} />
          <YAxis {...Y_AXIS_PROPS} />
          <Tooltip
            {...TOOLTIP_PROPS}
            cursor={<BandCursor />}
            content={({ active, payload }: ChartTipProps<FetchDay>) => {
              const row = payload?.[0]?.payload;
              if (!active || !row) return null;
              const finished = row.succeeded + row.failed;
              return (
                <ChartTooltip
                  title={dayTitle(row.day, today)}
                  note={
                    finished > 0
                      ? `成功率 ${((row.succeeded / finished) * 100).toFixed(1)}%`
                      : '这天没有抓取'
                  }
                >
                  <TipRow color={ink(62)} label="成功" value={int(row.succeeded)} />
                  <TipRow color="var(--destructive)" label="失败" value={int(row.failed)} />
                  {row.running > 0 ? <TipRow label="进行中" value={int(row.running)} /> : null}
                </ChartTooltip>
              );
            }}
          />
          <Bar dataKey="succeeded" stackId="f" fill={ink(62)} isAnimationActive={false} />
          <Bar
            dataKey="failed"
            stackId="f"
            fill="var(--destructive)"
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

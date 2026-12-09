'use client';

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@sheepfold/ui/components/chart';
import { cn } from '@sheepfold/ui/lib/utils';
import { ToggleGroup, ToggleGroupItem } from '@sheepfold/ui/components/toggle-group';
import type { PcPartDayPrice, PcPartPlatform } from '@sheepfold/domain';
import { useState } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { SPARK_ACTIVE_DOT, SPARK_TOOLTIP_PROPS, SparkTooltip } from '@/components/spark-tooltip';
import { KEY_GROUP, KEY_ITEM } from '@sheepfold/ui/lib/keys';
import { monthDay, shortDay } from '@/lib/mini-games';
import { priceText } from '@/lib/pc-parts';

function priceDomain(prices: number[]): [number, number] {
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const pad = Math.max((max - min) * 0.1, ((max + min) / 2) * 0.02);
  return [Math.max(0, min - pad), max + pad];
}

const sparkConfig = {} satisfies ChartConfig;

export function PcPartSparkline({ data, muted }: { data: PcPartDayPrice[]; muted: boolean }) {
  if (data.length < 2) return <span className="block h-8 w-24" />;
  const change = data.at(-1)!.price / data[0]!.price - 1;
  const color =
    muted || !Number.isFinite(change) || Math.abs(change) < 0.0005
      ? 'var(--muted-foreground)'
      : change > 0
        ? 'var(--rise)'
        : 'var(--fall)';
  return (
    <ChartContainer
      config={sparkConfig}
      className="aspect-auto h-8 w-24"
      // 量出容器大小之前先按 h-8 w-24 画，免得按默认的 320×200 画出一大块溢出来
      initialDimension={{ width: 96, height: 32 }}
    >
      <LineChart data={data} margin={{ top: 3, bottom: 3, left: 1, right: 1 }}>
        <YAxis hide domain={priceDomain(data.map((point) => point.price))} />
        <ChartTooltip
          {...SPARK_TOOLTIP_PROPS}
          cursor={{ stroke: 'var(--border)' }}
          content={
            <SparkTooltip<PcPartDayPrice> format={(point) => `到手价 ${priceText(point.price)}`} />
          }
        />
        <Line
          dataKey="price"
          type="stepAfter"
          stroke={color}
          strokeWidth={1.25}
          dot={false}
          activeDot={{ ...SPARK_ACTIVE_DOT, fill: color }}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

const label = (day: unknown) => (typeof day === 'string' ? monthDay(day) : '');

export function PcPartPriceChart({
  series,
  listSeries,
}: {
  series: { platform: PcPartPlatform; label: string; points: PcPartDayPrice[] }[];
  listSeries: PcPartDayPrice[];
}) {
  const [view, setView] = useState<'final' | 'list'>('final');
  const lines =
    view === 'final'
      ? series
      : [{ platform: 'list' as const, label: '页面价', points: listSeries }];
  const shown = lines.filter((s) => s.points.length > 0);
  const config = Object.fromEntries(
    shown.map((s, index) => [s.platform, { label: s.label, color: `var(--chart-${index + 1})` }]),
  ) satisfies ChartConfig;
  const days = [...new Set(shown.flatMap((s) => s.points.map((p) => p.day)))].sort();
  const data = days.map((day) => ({
    day,
    ...Object.fromEntries(
      shown.map((s) => [s.platform, s.points.find((p) => p.day === day)?.price ?? null]),
    ),
  }));
  return (
    <div className="flex flex-col gap-3">
      <ToggleGroup
        type="single"
        size="sm"
        spacing={1}
        value={view}
        onValueChange={(value) => value && setView(value as 'final' | 'list')}
        className={cn(KEY_GROUP, 'self-start')}
      >
        <ToggleGroupItem value="final" className={KEY_ITEM}>
          到手价
        </ToggleGroupItem>
        <ToggleGroupItem value="list" className={KEY_ITEM}>
          页面价
        </ToggleGroupItem>
      </ToggleGroup>
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <LineChart data={data} margin={{ left: 0, right: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={32}
            tickFormatter={shortDay}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            domain={['auto', 'auto']}
            tickFormatter={(value: number) => priceText(Math.round(value))}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={label}
                formatter={(value, name, item) => (
                  <div className="flex w-full items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="size-2.5 shrink-0 rounded-[2px]"
                        style={{ background: item.color }}
                      />
                      {config[String(name)]?.label ?? name}
                    </span>
                    <span className="font-medium text-foreground tabular-nums">
                      {priceText(Number(value))}
                    </span>
                  </div>
                )}
              />
            }
          />
          {shown.length > 1 ? <ChartLegend content={<ChartLegendContent />} /> : null}
          {shown.map((s) => (
            <Line
              key={s.platform}
              dataKey={s.platform}
              type="stepAfter"
              stroke={`var(--color-${s.platform})`}
              strokeWidth={1.5}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </div>
  );
}

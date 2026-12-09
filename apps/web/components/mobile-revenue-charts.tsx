'use client';

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@sheepfold/ui/components/chart';
import { Area, AreaChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { roughRevenue } from '@/lib/mobile-revenue';

const revenueConfig = {
  revenue: { label: '收入估算', color: 'var(--chart-1)' },
} satisfies ChartConfig;
const rankConfig = {
  rank: { label: '畅销榜名次', color: 'var(--chart-2)' },
} satisfies ChartConfig;

const tick = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const label = (day: unknown) =>
  typeof day === 'string'
    ? `${day.slice(0, 4)} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`
    : '';

export function MobileRevenueChart({ data }: { data: { day: string; revenue: number }[] }) {
  return (
    <ChartContainer config={revenueConfig} className="aspect-auto h-64 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={tick}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={68}
          tickFormatter={(value: number) => roughRevenue(value)}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              indicator="line"
              labelFormatter={label}
              formatter={(value) => (
                <span className="tabular-nums">{roughRevenue(Number(value))}</span>
              )}
            />
          }
        />
        <Area
          dataKey="revenue"
          type="monotone"
          stroke="var(--color-revenue)"
          fill="var(--color-revenue)"
          fillOpacity={0.15}
          strokeWidth={1.5}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

export function ChartRankHistory({ data }: { data: { day: string; rank: number }[] }) {
  return (
    <ChartContainer config={rankConfig} className="aspect-auto h-44 w-full">
      <LineChart data={data} margin={{ left: 0, right: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={tick}
        />
        <YAxis
          reversed
          tickLine={false}
          axisLine={false}
          width={32}
          domain={[1, 'dataMax']}
          allowDecimals={false}
        />
        <ChartTooltip content={<ChartTooltipContent indicator="line" labelFormatter={label} />} />
        <Line
          dataKey="rank"
          type="stepAfter"
          stroke="var(--color-rank)"
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

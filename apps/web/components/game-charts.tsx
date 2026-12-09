'use client';

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@sheepfold/ui/components/chart';
import { Area, AreaChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { chartDay, chartMoment } from '@/lib/time';

type Point = { at: string; value: number };

const playersConfig = {
  value: { label: '同时在线', color: 'var(--chart-1)' },
} satisfies ChartConfig;
const followersConfig = {
  value: { label: '关注数', color: 'var(--chart-2)' },
} satisfies ChartConfig;

const tick = (at: string) => chartDay(new Date(at));
const label = (at: unknown) => (typeof at === 'string' ? chartMoment(new Date(at)) : '');

export function GamePlayersChart({ data }: { data: Point[] }) {
  return (
    <ChartContainer config={playersConfig} className="aspect-auto h-56 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="at"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={tick}
        />
        <YAxis tickLine={false} axisLine={false} width={48} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" labelFormatter={label} />} />
        <Area
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          fill="var(--color-value)"
          fillOpacity={0.2}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

export function GameFollowersChart({ data }: { data: Point[] }) {
  return (
    <ChartContainer config={followersConfig} className="aspect-auto h-56 w-full">
      <LineChart data={data} margin={{ left: 0, right: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="at"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={tick}
        />
        <YAxis tickLine={false} axisLine={false} width={48} domain={['auto', 'auto']} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" labelFormatter={label} />} />
        <Line
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

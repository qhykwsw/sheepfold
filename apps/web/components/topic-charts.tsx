'use client';

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@sheepfold/ui/components/chart';
import { cn } from '@sheepfold/ui/lib/utils';
import { Area, AreaChart, CartesianGrid, XAxis } from 'recharts';
import { SPARK_ACTIVE_DOT, SPARK_TOOLTIP_PROPS, SparkTooltip } from '@/components/spark-tooltip';

const config = {
  buzz: { label: '讨论度', color: 'var(--chart-1)' },
} satisfies ChartConfig;

type Point = { day: string; buzz: number };

const TONES = { rise: 'var(--rise)', fall: 'var(--fall)', flat: 'var(--subtle-foreground)' };

export function TopicSparkline({
  data,
  tone,
  className,
}: {
  data: Point[];
  tone?: keyof typeof TONES;
  className?: string;
}) {
  const color = tone ? TONES[tone] : 'var(--color-buzz)';
  return (
    <ChartContainer config={config} className={cn('aspect-auto h-10 w-32', className)}>
      <AreaChart data={data} margin={{ top: 3, bottom: 2, left: 1, right: 1 }}>
        <ChartTooltip
          {...SPARK_TOOLTIP_PROPS}
          cursor={{ stroke: 'var(--border)' }}
          content={<SparkTooltip<Point> format={(point) => `讨论度 ${point.buzz.toFixed(1)}`} />}
        />
        <Area
          dataKey="buzz"
          type="monotone"
          stroke={color}
          fill={color}
          fillOpacity={0.15}
          strokeWidth={1.5}
          activeDot={{ ...SPARK_ACTIVE_DOT, fill: color }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

export function TopicTrendChart({ data }: { data: Point[] }) {
  return (
    <ChartContainer config={config} className="aspect-auto h-56 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={(day: string) => day.slice(5)}
        />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <Area
          dataKey="buzz"
          type="monotone"
          stroke="var(--color-buzz)"
          fill="var(--color-buzz)"
          fillOpacity={0.2}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

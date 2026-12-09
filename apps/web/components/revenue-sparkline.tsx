'use client';

import { cn } from '@sheepfold/ui/lib/utils';
import { ChartContainer, ChartTooltip, type ChartConfig } from '@sheepfold/ui/components/chart';
import { Area, AreaChart } from 'recharts';
import { SPARK_ACTIVE_DOT, SPARK_TOOLTIP_PROPS, SparkTooltip } from '@/components/spark-tooltip';
import { roughRevenue } from '@/lib/mobile-revenue';

const config = {} satisfies ChartConfig;

export function RevenueSparkline({
  data,
  strong = false,
  className = 'h-8 w-24',
}: {
  data: { day: string; revenue: number }[];
  strong?: boolean;
  className?: string;
}) {
  if (data.length < 2) return <span className={cn('block', className)} />;
  const color = strong ? 'var(--foreground)' : 'var(--muted-foreground)';
  return (
    <ChartContainer config={config} className={cn('aspect-auto', className)}>
      <AreaChart data={data} margin={{ top: 3, bottom: 2, left: 1, right: 1 }}>
        <ChartTooltip
          {...SPARK_TOOLTIP_PROPS}
          cursor={{ stroke: 'var(--border)' }}
          content={
            <SparkTooltip<{ day: string; revenue: number }>
              format={(point) => `收入估算 ${roughRevenue(point.revenue)}元`}
            />
          }
        />
        <Area
          dataKey="revenue"
          type="monotone"
          stroke={color}
          fill={color}
          fillOpacity={strong ? 0.16 : 0.12}
          strokeWidth={strong ? 2 : 1.25}
          activeDot={{ ...SPARK_ACTIVE_DOT, fill: 'var(--foreground)' }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

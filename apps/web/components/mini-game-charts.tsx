'use client';

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@sheepfold/ui/components/chart';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { monthDay, shortDay } from '@/lib/mini-games';

const label = (day: unknown) => (typeof day === 'string' ? monthDay(day) : '');
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];

export function MiniGameRankChart({
  series,
}: {
  series: { key: string; label: string; points: { day: string; rank: number }[] }[];
}) {
  // 图表的配置名要能当 CSS 变量名，榜单写法里的冒号换掉
  const keyOf = (key: string) => key.replace(/[^\w-]/g, '_');
  const config = Object.fromEntries(
    series.map((s, index) => [
      keyOf(s.key),
      { label: s.label, color: COLORS[index % COLORS.length] },
    ]),
  ) satisfies ChartConfig;
  const days = [...new Set(series.flatMap((s) => s.points.map((p) => p.day)))].sort();
  const data = days.map((day) => ({
    day,
    ...Object.fromEntries(
      series.map((s) => [keyOf(s.key), s.points.find((p) => p.day === day)?.rank ?? null]),
    ),
  }));
  return (
    <ChartContainer config={config} className="aspect-auto h-60 w-full">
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
          reversed
          tickLine={false}
          axisLine={false}
          width={36}
          domain={[1, 'dataMax']}
          allowDecimals={false}
        />
        <ChartTooltip content={<ChartTooltipContent indicator="line" labelFormatter={label} />} />
        <ChartLegend content={<ChartLegendContent />} />
        {series.map((s) => (
          <Line
            key={s.key}
            dataKey={keyOf(s.key)}
            type="linear"
            stroke={`var(--color-${keyOf(s.key)})`}
            strokeWidth={1.5}
            dot={{ r: 2 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}

const countConfig = {
  value: { label: '数量', color: 'var(--chart-2)' },
} satisfies ChartConfig;

export function MiniGameCountChart({
  data,
  name,
}: {
  data: { day: string; value: number }[];
  name: string;
}) {
  return (
    <ChartContainer
      config={{ value: { ...countConfig.value, label: name } }}
      className="aspect-auto h-48 w-full"
    >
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
          tickFormatter={(value: number) => value.toLocaleString('en-US')}
        />
        <ChartTooltip content={<ChartTooltipContent indicator="line" labelFormatter={label} />} />
        <Line
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

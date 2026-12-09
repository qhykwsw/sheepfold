import { cn } from '@sheepfold/ui/lib/utils';
import type { ReactNode } from 'react';
import { md, weekday } from '@/lib/format';
import { Dot } from './pill';

export const ink = (percent: number) =>
  `color-mix(in oklch, var(--foreground) ${percent}%, var(--background))`;

const AXIS_TICK = { fontSize: 11, fill: 'var(--subtle-foreground)' };
export const X_AXIS_PROPS = {
  tickLine: false,
  axisLine: { stroke: 'var(--input)' },
  tick: AXIS_TICK,
  tickMargin: 8,
  minTickGap: 28,
} as const;
export const Y_AXIS_PROPS = {
  width: 40,
  tickLine: false,
  axisLine: false,
  tick: AXIS_TICK,
  allowDecimals: false,
} as const;
export const GRID_PROPS = { vertical: false, stroke: 'var(--border)' } as const;
export const TOOLTIP_PROPS = { isAnimationActive: false, offset: 14 } as const;
// 量出真实尺寸前先用它，免得 Recharts 在控制台报宽高为 -1
export const CHART_INITIAL_SIZE = { width: 600, height: 240 } as const;

export const dayTick = (today: string) => (day: string) => (day === today ? '今天' : md(day));

export const dayTitle = (day: string, today: string) =>
  `${md(day)} 周${weekday(day)}${day === today ? '（今天，还没过完）' : ''}`;

export interface ChartTipProps<T> {
  active?: boolean;
  payload?: readonly { payload?: T }[];
}

export function ChartTooltip({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-48 rounded-[12px] border-2 border-foreground bg-card px-3 py-2.5 text-xs shadow-hard-sm">
      <p className="mb-1.5 font-bold">{title}</p>
      {children}
      {note ? <p className="mt-1.5 text-subtle-foreground">{note}</p> : null}
    </div>
  );
}

export function TipRow({
  color,
  label,
  value,
  strong = false,
}: {
  color?: string;
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
}) {
  return (
    <p
      className={cn(
        'flex items-center justify-between gap-6 leading-6',
        strong && 'rule-dots mt-1 pt-1.5 font-bold',
      )}
    >
      <span className={cn('flex items-center gap-2', !strong && 'text-muted-foreground')}>
        {color ? <Dot color={color} /> : null}
        {label}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </p>
  );
}

export function BandCursor({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
}: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}) {
  return (
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={4}
      fill="var(--brand)"
      fillOpacity={0.3}
      pointerEvents="none"
    />
  );
}

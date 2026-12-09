'use client';

import { monthDay } from '@/lib/mini-games';

export function SparkTooltip<T extends { day: string }>({
  active,
  payload,
  format,
}: {
  active?: boolean;
  payload?: readonly { payload?: unknown }[];
  format: (point: T) => string;
}) {
  const point = active ? (payload?.[0]?.payload as T | undefined) : undefined;
  if (!point) return null;
  return (
    <div className="rounded-md border bg-background px-2 py-1 text-xs whitespace-nowrap shadow-md">
      <span className="text-muted-foreground">{monthDay(point.day)}</span>
      <span className="ml-2 font-medium text-foreground tabular-nums">{format(point)}</span>
    </div>
  );
}

// 小曲线只有几十像素高，提示框要能画到曲线外面；小曲线多在行尾，提示框放在光标左边
export const SPARK_TOOLTIP_PROPS = {
  allowEscapeViewBox: { x: true, y: true },
  reverseDirection: { x: true },
  wrapperStyle: { zIndex: 30, pointerEvents: 'none' },
  offset: 12,
  isAnimationActive: false,
} as const;

export const SPARK_ACTIVE_DOT = { r: 2.5, strokeWidth: 0 } as const;

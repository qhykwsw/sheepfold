'use client';

import { Tooltip, TooltipContent, TooltipTrigger } from '@sheepfold/ui/components/tooltip';
import { cn } from '@sheepfold/ui/lib/utils';
import { Check, LoaderCircle, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { md, weekday } from '@/lib/format';
import type { CellState } from '@/lib/tone';

interface GridCell {
  day: string;
  state: CellState;
  runs: number;
  text?: string | null;
  href?: string;
}

export interface GridRow {
  key: string;
  label: string;
  sub?: string;
  cells: GridCell[];
}

const STATE_LABEL: Record<NonNullable<CellState>, string> = {
  ok: '成功',
  failed: '失败',
  mixed: '有失败也有成功',
  running: '进行中',
};

const ICON: Record<NonNullable<CellState>, LucideIcon> = {
  ok: Check,
  failed: X,
  mixed: TriangleAlert,
  running: LoaderCircle,
};

const CELL: Record<NonNullable<CellState>, string> = {
  ok: 'border-ok bg-ok/15 text-ok',
  failed: 'border-foreground bg-destructive text-card',
  mixed: 'border-warn bg-wash text-warn',
  running: 'border-warn bg-card text-warn',
};

const DOT: Record<NonNullable<CellState>, string> = {
  ok: 'bg-ok',
  failed: 'bg-destructive',
  mixed: 'bg-warn',
  running: 'bg-warn',
};

function Mark({ state }: { state: NonNullable<CellState> }) {
  const Icon = ICON[state];
  return (
    <Icon
      className={cn(
        'size-3.5 max-md:size-3',
        state === 'running' && 'animate-spin motion-reduce:animate-none',
      )}
      strokeWidth={2.6}
    />
  );
}

function Cell({ row, cell, today }: { row: GridRow; cell: GridCell; today: string }) {
  const base =
    'relative flex h-7 w-full items-center justify-center rounded-[6px] border-[1.5px] transition-[transform,filter] max-md:h-6 max-md:rounded-[5px]';
  if (!cell.state)
    return (
      <span
        role="img"
        aria-label={`${row.label} ${md(cell.day)}：没有运行`}
        className={cn(base, 'dither-25 border-transparent bg-card opacity-25')}
      />
    );
  const label = `${row.label} ${md(cell.day)}：${STATE_LABEL[cell.state]}${cell.runs > 1 ? `，跑了 ${cell.runs} 次` : ''}`;
  const inner = (
    <>
      <Mark state={cell.state} />
      {cell.runs > 1 ? (
        <i className="absolute -top-1 -right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-foreground px-[3px] text-[9.5px] leading-none font-semibold text-background not-italic tabular-nums ring-[1.5px] ring-card max-md:hidden">
          {cell.runs}
        </i>
      ) : null}
    </>
  );
  const className = cn(
    base,
    CELL[cell.state],
    cell.href &&
      'hover:-translate-y-px hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none',
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {cell.href ? (
          <Link href={cell.href} scroll={false} aria-label={label} className={className}>
            {inner}
          </Link>
        ) : (
          <span role="img" aria-label={label} tabIndex={0} className={className}>
            {inner}
          </span>
        )}
      </TooltipTrigger>
      {/* 提示框默认横排，几段文字会挤成几列逐字竖排 */}
      <TooltipContent
        side="top"
        className="w-72 max-w-[calc(100vw-2rem)] flex-col items-stretch gap-0 px-3.5 py-3 text-left leading-relaxed"
      >
        <div className="flex items-center justify-between gap-3">
          <b className="min-w-0 truncate text-[13px] font-semibold">{row.label}</b>
          <span className="flex shrink-0 items-center gap-1.5 font-medium">
            <i className={cn('size-2 rounded-full', DOT[cell.state])} />
            {STATE_LABEL[cell.state]}
          </span>
        </div>
        <p className="mt-0.5 tabular-nums opacity-60">
          {md(cell.day)} {cell.day === today ? '今天' : `周${weekday(cell.day)}`}
          {cell.runs > 1 ? ` · 这天跑了 ${cell.runs} 次，下面是最后一次` : ''}
        </p>
        {cell.text ? (
          <p className="mt-2 line-clamp-4 border-t border-background/15 pt-2 break-words">
            {cell.text}
          </p>
        ) : null}
        {cell.href ? <p className="mt-2 opacity-60">点格子看这次运行的详情</p> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function StatusGrid({
  rows,
  days,
  today,
  corner,
  mobileDays = 7,
}: {
  rows: GridRow[];
  days: string[];
  today: string;
  corner?: string;
  mobileDays?: number;
}) {
  const shown = Math.min(mobileDays, days.length);
  const early = (i: number) => i < days.length - shown;
  const vars = { '--days': days.length, '--mobile-days': shown } as CSSProperties;
  return (
    <div
      className="grid grid-cols-[5.5rem_repeat(var(--mobile-days),minmax(0,1fr))] gap-x-1 gap-y-1.5 md:grid-cols-[minmax(7rem,13rem)_repeat(var(--days),minmax(0,1fr))]"
      style={vars}
      role="table"
    >
      <div role="row" className="contents">
        <span role="columnheader" className="self-end pb-1 text-[11.5px] text-subtle-foreground">
          {corner}
        </span>
        {days.map((day, i) => {
          const sunday = weekday(day) === '日';
          return (
            <span
              key={day}
              role="columnheader"
              className={cn(
                'pb-1 text-center leading-tight tabular-nums',
                early(i) && 'max-md:hidden',
              )}
            >
              <span
                className={cn(
                  'block text-xs text-muted-foreground max-md:text-[11px]',
                  (sunday || day === today) && 'font-semibold text-foreground',
                )}
              >
                {md(day)}
              </span>
              <span
                className={cn(
                  'block text-[10.5px] text-subtle-foreground',
                  day === today && 'font-semibold text-muted-foreground',
                )}
              >
                {day === today ? '今天' : `周${weekday(day)}`}
              </span>
            </span>
          );
        })}
      </div>
      {rows.map((row) => (
        <div key={row.key} role="row" className="contents">
          <span role="rowheader" className="min-w-0 self-center pr-2 leading-tight">
            <span className="block truncate text-[13px] font-medium max-md:text-xs">
              {row.label}
            </span>
            {row.sub ? (
              <span className="block truncate text-[11.5px] text-subtle-foreground max-md:text-[10px]">
                {row.sub}
              </span>
            ) : null}
          </span>
          {row.cells.map((cell, i) => (
            <span key={cell.day} role="cell" className={cn('min-w-0', early(i) && 'max-md:hidden')}>
              <Cell row={row} cell={cell} today={today} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function StatusGridLegend() {
  const item = (state: NonNullable<CellState>) => (
    <li key={state} className="flex items-center gap-1.5">
      <span
        className={cn(
          'grid h-[18px] w-5 place-items-center rounded-[5px] border-[1.5px]',
          CELL[state],
        )}
      >
        <Mark state={state} />
      </span>
      {STATE_LABEL[state]}
    </li>
  );
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
      {(['ok', 'failed', 'mixed', 'running'] as const).map(item)}
      <li className="flex items-center gap-1.5">
        <span className="dither-25 h-[18px] w-5 rounded-[5px] opacity-25" />
        没有运行
      </li>
    </ul>
  );
}

import { cn } from '@sheepfold/ui/lib/utils';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { delta } from '@/lib/format';
import { Panel } from './panel';
import { Sparkline } from './sparkline';

export function StatTile({
  label,
  value,
  spark,
  foot,
  tone,
  hero = false,
  className,
}: {
  label: string;
  value: ReactNode;
  spark?: ReactNode;
  foot?: ReactNode;
  tone?: 'bad' | 'warn';
  hero?: boolean;
  className?: string;
}) {
  return (
    <Panel className={cn(!hero && 'px-4 py-3.5 max-md:p-3.5', className)}>
      <p
        className={cn(
          'text-[12.5px] font-bold',
          hero
            ? 'w-fit rounded-full border-[1.5px] border-foreground bg-brand px-2 leading-5'
            : 'text-muted-foreground',
        )}
      >
        {label}
      </p>
      <div className="mt-2 flex items-end justify-between gap-3 max-md:flex-col max-md:items-stretch max-md:gap-2">
        <div
          className={cn(
            'pixel leading-tight font-bold whitespace-nowrap tabular-nums',
            hero ? 'text-[28px] max-md:text-[22px]' : 'text-[22px] max-md:text-lg',
            tone === 'bad' && 'text-destructive',
            tone === 'warn' && 'text-warn',
          )}
        >
          {value}
        </div>
        {spark}
      </div>
      {foot ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {foot}
        </div>
      ) : null}
    </Panel>
  );
}

export function TileSpark({ values, title }: { values: number[]; title: string }) {
  return (
    <span className="mb-1 max-w-32 min-w-12 flex-1 basis-0 max-md:mb-0 max-md:max-w-none max-md:flex-none">
      <Sparkline values={values} title={title} className="h-9 w-full overflow-visible max-md:h-7" />
    </span>
  );
}

export function TileSteps({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <span
      className="mb-1.5 flex max-w-32 min-w-[4.5rem] flex-1 basis-0 gap-1 max-md:mb-0 max-md:flex-none"
      role="img"
      aria-label={label}
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-3 flex-1 border-[1.5px] border-foreground',
            i < done ? 'bg-brand' : 'bg-card',
          )}
        />
      ))}
    </span>
  );
}

export function DeltaPill({ now, before }: { now: number; before: number }) {
  const { pct, dir } = delta(now, before);
  const Arrow = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-0.5 rounded-full border-[1.5px] pr-2 pl-1.5 text-xs font-bold tabular-nums',
        dir === 'up'
          ? 'border-rise bg-rise/10 text-rise'
          : dir === 'down'
            ? 'border-fall bg-fall/10 text-fall'
            : 'border-foreground/25 bg-muted text-muted-foreground',
      )}
    >
      <Arrow className="size-3.5" strokeWidth={2.4} />
      {pct === null ? '—' : `${Math.abs(pct)}%`}
    </span>
  );
}

export function TileChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center rounded-full border-[1.5px] border-foreground bg-card px-2 font-bold text-foreground tabular-nums">
      {children}
    </span>
  );
}

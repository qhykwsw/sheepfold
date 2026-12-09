import { cn } from '@sheepfold/ui/lib/utils';
import type { ReactNode } from 'react';
import type { Tone } from '@/lib/tone';

const PILL = {
  default: 'border-foreground/25 bg-muted text-muted-foreground',
  ok: 'border-ok bg-ok/10 text-ok',
  warn: 'border-warn bg-warn/10 text-warn',
  bad: 'border-destructive bg-destructive/10 text-destructive',
  brand: 'border-foreground bg-brand text-foreground',
  outline: 'border-foreground bg-card text-foreground',
};

export type PillTone = keyof typeof PILL;

export const toneOf = (tone: Tone): PillTone => (tone === 'unknown' ? 'default' : tone);

export function Pill({
  tone = 'default',
  className,
  children,
  title,
}: {
  tone?: PillTone;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-full border-[1.5px] px-2 text-xs font-bold whitespace-nowrap [&>svg]:size-3.5',
        PILL[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Dot({
  color,
  shape = 'square',
  className,
}: {
  color: string;
  shape?: 'square' | 'round';
  className?: string;
}) {
  return (
    <i
      aria-hidden="true"
      className={cn(
        'inline-block size-2.5 shrink-0',
        shape === 'square' ? 'rounded-none' : 'rounded-full',
        className,
      )}
      style={{ background: color }}
    />
  );
}

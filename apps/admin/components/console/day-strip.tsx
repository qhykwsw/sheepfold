import { cn } from '@sheepfold/ui/lib/utils';
import type { CellState } from '@/lib/tone';

const STRIP: Record<NonNullable<CellState>, string> = {
  ok: 'bg-foreground',
  failed: 'bg-destructive',
  mixed: 'bg-warn',
  running: 'border-[1.5px] border-warn bg-card',
};

export function DayStrip({
  strip,
  label = '近 7 天每天的结果',
}: {
  strip: CellState[];
  label?: string;
}) {
  return (
    <span className="flex shrink-0 gap-[3px]" role="img" aria-label={label}>
      {strip.map((state, i) => (
        <i key={i} className={cn('size-2.5', state ? STRIP[state] : 'dither-50 opacity-30')} />
      ))}
    </span>
  );
}

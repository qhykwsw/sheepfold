import { cn } from '@sheepfold/ui/lib/utils';
import { changeText } from '@/lib/pc-parts';

export function PcPartChange({ value, className }: { value: number | null; className?: string }) {
  if (value === null) {
    return <span className={cn('tabular-nums text-subtle-foreground', className)}>—</span>;
  }
  const text = changeText(value);
  return (
    <span
      className={cn(
        'tabular-nums',
        text === '0.0%' ? 'text-subtle-foreground' : value > 0 ? 'text-rise' : 'text-fall',
        className,
      )}
    >
      {text}
    </span>
  );
}

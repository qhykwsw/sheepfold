import { cn } from '@sheepfold/ui/lib/utils';
import { yoyText } from '@/lib/earnings';

export function Yoy({
  value,
  note,
  className,
}: {
  value: number | null;
  note?: string | null;
  className?: string;
}) {
  if (value === null) {
    return note ? <span className={cn('text-muted-foreground', className)}>{note}</span> : null;
  }
  return (
    <span className={cn('tabular-nums', value >= 0 ? 'text-rise' : 'text-fall', className)}>
      {yoyText(value)}
    </span>
  );
}

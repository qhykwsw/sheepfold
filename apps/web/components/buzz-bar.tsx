import { cn } from '@sheepfold/ui/lib/utils';
import { buzzCeilings } from '@/lib/buzz';

const CELLS = 10;

// 同属几个领域时取最满的那一格；再冷的事件也亮一格，免得像没有数据
export async function BuzzBar({
  buzz,
  domains,
  size = 'sm',
  className,
}: {
  buzz: number;
  domains: readonly string[];
  size?: 'sm' | 'lg';
  className?: string;
}) {
  const ceilings = await buzzCeilings();
  const own = domains.map((domain) => ceilings[domain] ?? 0).filter((value) => value > 0);
  const ceiling = own.length > 0 ? Math.min(...own) : Math.max(0, ...Object.values(ceilings));
  const lit = ceiling > 0 ? Math.max(1, Math.round(Math.min(1, buzz / ceiling) * CELLS)) : 0;
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 gap-[2px]', className)}>
      {Array.from({ length: CELLS }, (_, index) => (
        <span
          key={index}
          className={cn(
            size === 'lg' ? 'h-3.5 w-[9px]' : 'h-2.5 w-[5px]',
            index < lit ? 'bg-foreground' : 'bg-foreground/12',
          )}
        />
      ))}
    </span>
  );
}

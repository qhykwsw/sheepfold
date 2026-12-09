import { cn } from '@sheepfold/ui/lib/utils';

export function RankNumber({
  rank,
  highlight = false,
  className,
}: {
  rank: number;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'pixel grid h-7 min-w-7 place-items-center self-start justify-self-start rounded-[8px] px-1 text-base leading-none font-bold',
        highlight ? 'bg-foreground text-brand' : 'text-subtle-foreground',
        className,
      )}
    >
      {rank}
    </span>
  );
}

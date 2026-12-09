import { cn } from '@sheepfold/ui/lib/utils';

export function RankChange({
  rank,
  previousRank,
  compact = false,
  className,
}: {
  rank: number | null;
  previousRank: number | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    const diff = rank !== null && previousRank ? previousRank - rank : 0;
    return (
      <span
        className={cn(
          diff > 0 ? 'text-rise' : diff < 0 ? 'text-fall' : 'text-subtle-foreground',
          className,
        )}
      >
        {diff > 0 ? `▲${diff}` : diff < 0 ? `▼${-diff}` : '–'}
      </span>
    );
  }
  if (previousRank === undefined || rank === null) return null;
  const pill =
    'inline-flex h-[1.375rem] min-w-[2.125rem] items-center justify-center rounded-full px-2 text-xs font-bold tabular-nums';
  if (previousRank === null)
    return <span className={cn(pill, 'bg-pop text-card', className)}>新</span>;
  const diff = previousRank - rank;
  if (diff === 0) return <span className={cn(pill, 'text-subtle-foreground', className)}>—</span>;
  return diff > 0 ? (
    <span className={cn(pill, 'bg-rise text-card', className)}>▲{diff}</span>
  ) : (
    <span className={cn(pill, 'bg-fall text-card', className)}>▼{-diff}</span>
  );
}

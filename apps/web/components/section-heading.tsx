import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function SectionHeading({
  title,
  aside,
  href,
  size = 'md',
  className,
}: {
  title: string;
  aside?: ReactNode;
  href?: string;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <header className={cn('flex flex-wrap items-center gap-x-3.5 gap-y-2', className)}>
      <h2
        className={cn(
          'max-w-full border-foreground bg-brand font-black',
          size === 'lg'
            ? 'rounded-[14px] border-[2.5px] px-4 py-0.5 text-[1.375rem] leading-[1.45] shadow-hard-sm'
            : 'rounded-[11px] border-2 px-3 py-0.5 text-base leading-[1.5] shadow-[2px_2px_0_var(--foreground)]',
        )}
      >
        {title}
      </h2>
      {aside && !href ? (
        <span className="min-w-0 text-xs text-muted-foreground tabular-nums">{aside}</span>
      ) : null}
      <span aria-hidden="true" className="dither-25-lg h-3 min-w-6 flex-1" />
      {aside && href ? (
        <Link
          href={href}
          className="press shrink-0 rounded-full border-2 border-foreground bg-card px-3 py-0.5 text-xs font-bold [--hard:2px] shadow-[2px_2px_0_var(--foreground)] hover:bg-brand"
        >
          {aside} ›
        </Link>
      ) : null}
    </header>
  );
}

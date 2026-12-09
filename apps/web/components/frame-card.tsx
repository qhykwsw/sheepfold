import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function FrameCard({
  title,
  titleHref,
  aside,
  href,
  className,
  children,
}: {
  title: string;
  titleHref?: string;
  aside?: ReactNode;
  href?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('frame overflow-hidden', className)}>
      <header className="flex items-center justify-between gap-3 border-b-[2.5px] border-foreground bg-brand px-4 py-2.5">
        <h2 className="shrink-0 text-lg leading-snug font-black">
          {titleHref ? (
            <Link href={titleHref} className="underline-offset-4 hover:underline">
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        {aside ? (
          href ? (
            <Link
              href={href}
              className="truncate rounded-full bg-foreground px-2.5 py-0.5 text-xs font-bold text-background transition-colors hover:bg-card hover:text-foreground"
            >
              {aside} ›
            </Link>
          ) : (
            <span className="truncate text-xs font-medium text-foreground/70">{aside}</span>
          )
        ) : null}
      </header>
      <div className="px-4 py-2">{children}</div>
    </section>
  );
}

export const DOTTED_LIST = '[&>li+li]:rule-dots';

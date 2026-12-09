import { cn } from '@sheepfold/ui/lib/utils';
import type { ReactNode } from 'react';

export function PageShell({
  title,
  desc,
  actions,
  banner,
  className,
  children,
}: {
  title: string;
  desc?: ReactNode;
  actions?: ReactNode;
  banner?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('mx-auto w-full max-w-[1560px] min-w-0', className)}>
      {banner ? <div className="mb-5">{banner}</div> : null}
      <header className="mb-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="max-w-full rounded-[14px] border-[2.5px] border-foreground bg-brand px-4 py-0.5 text-[1.5rem] leading-[1.4] font-black shadow-hard-sm max-md:text-xl">
            {title}
          </h1>
          <span aria-hidden="true" className="dither-25-lg h-3 min-w-6 flex-1" />
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
        {desc ? (
          <p className="mt-3 max-w-[90ch] text-[13px] leading-relaxed text-muted-foreground">
            {desc}
          </p>
        ) : null}
      </header>
      <div className="flex flex-col gap-5 max-md:gap-4">{children}</div>
    </div>
  );
}

export function CardGrid({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('grid grid-cols-12 gap-5 max-md:gap-4', className)}>{children}</div>;
}

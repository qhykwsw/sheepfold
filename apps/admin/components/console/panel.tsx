import { Card } from '@sheepfold/ui/components/card';
import { cn } from '@sheepfold/ui/lib/utils';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function Panel({
  className,
  flush = false,
  id,
  children,
}: {
  className?: string;
  flush?: boolean;
  id?: string;
  children: ReactNode;
}) {
  return (
    <Card
      id={id}
      className={cn(
        'frame min-w-0 scroll-mt-20 gap-0 overflow-visible py-0 ring-0',
        flush ? 'p-0' : 'px-5 py-[18px] max-md:p-4',
        className,
      )}
    >
      {children}
    </Card>
  );
}

export function PanelHead({
  title,
  sub,
  right,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="inline-block max-w-full rounded-[10px] border-2 border-foreground bg-brand px-2.5 py-px text-[14.5px] leading-normal font-black shadow-[2px_2px_0_var(--foreground)]">
          {title}
        </h2>
        {sub ? <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{sub}</p> : null}
      </div>
      {right ? <div className="flex shrink-0 items-center gap-2">{right}</div> : null}
    </div>
  );
}

export function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="press flex items-center rounded-full border-2 border-foreground bg-card py-0.5 pr-1.5 pl-3 text-xs font-bold whitespace-nowrap shadow-[2px_2px_0_var(--foreground)] [--hard:2px] hover:bg-brand"
    >
      {children}
      <ChevronRight className="size-3.5" strokeWidth={2.5} />
    </Link>
  );
}

export function Empty({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p className={cn('py-8 text-center text-[13px] text-subtle-foreground', className)}>
      {children}
    </p>
  );
}

export function Fields({
  items,
  className,
}: {
  items: [label: string, value: ReactNode][];
  className?: string;
}) {
  return (
    <dl
      className={cn(
        'grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[13px] leading-relaxed',
        className,
      )}
    >
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SubHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="text-[13px] font-black">{children}</h3>
      {right ? <div className="text-xs text-muted-foreground">{right}</div> : null}
    </div>
  );
}

import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function Panel({
  href,
  domain,
  title,
  note,
  className,
  children,
}: {
  href: string;
  domain: string;
  title: string;
  note: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('frame flex flex-col overflow-hidden', className)}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-[2.5px] border-foreground bg-brand px-4 py-2.5">
        <h2 className="text-lg leading-snug font-black">
          <Link href={href} className="underline-offset-4 hover:underline">
            {title}
          </Link>
        </h2>
        <span className="rounded-full border-2 border-foreground/40 px-2 text-[0.6875rem] font-bold">
          {domain}
        </span>
        <span className="ml-auto truncate text-xs text-foreground/70">{note}</span>
        <Link
          href={href}
          className="shrink-0 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-bold text-background transition-colors hover:bg-card hover:text-foreground"
        >
          进入 ›
        </Link>
      </header>
      <div className="flex flex-1 flex-col px-4 py-3">{children}</div>
    </section>
  );
}

export const FILL_LIST = 'flex flex-1 flex-col';
export const FILL_ITEM = 'grid flex-1 content-center';

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-sm text-muted-foreground">{children}</p>;
}

export function Cover({ src, className }: { src: string | null; className: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={cn('rounded-[8px] border-2 border-foreground object-cover', className)}
    />
  ) : (
    <span
      className={cn('dither-25 block rounded-[8px] border-2 border-foreground bg-lcd', className)}
    />
  );
}

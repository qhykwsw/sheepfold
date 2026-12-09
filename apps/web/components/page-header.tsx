import type { ReactNode } from 'react';
import { Eyebrow } from '@/components/eyebrow';

export function PageHeader({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: { href: string; label: string };
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header>
      {eyebrow ? (
        <div className="mb-4">
          <Eyebrow href={eyebrow.href}>{eyebrow.label}</Eyebrow>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <h1 className="max-w-full rounded-[16px] border-[3px] border-foreground bg-brand px-4 py-1 text-[1.875rem] leading-[1.3] font-black shadow-hard md:px-5 md:text-[2.375rem]">
          {title}
        </h1>
        <span aria-hidden="true" className="dither-25-lg h-3 min-w-6 flex-1" />
      </div>
      <p className="mt-4 max-w-3xl text-[0.9375rem] leading-[1.8] text-muted-foreground">
        {description}
      </p>
      {children ? <div className="mt-5">{children}</div> : null}
    </header>
  );
}

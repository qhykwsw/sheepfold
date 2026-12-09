import Link from 'next/link';
import type { ReactNode } from 'react';

const style =
  'inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1 text-xs font-bold text-background';

export function Eyebrow({ href, children }: { href?: string; children: ReactNode }) {
  return href ? (
    <Link href={href} className={`${style} transition-colors hover:bg-brand hover:text-foreground`}>
      <span aria-hidden="true">‹</span>
      {children}
    </Link>
  ) : (
    <p className={style}>{children}</p>
  );
}

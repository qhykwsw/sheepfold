'use client';

import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/', label: '简报' },
  { href: '/feed', label: '快讯' },
  { href: '/hot', label: '热点' },
  { href: '/trends', label: '趋势' },
  { href: '/columns', label: '专栏' },
] as const;

export function SiteNav() {
  const pathname = usePathname();
  return (
    <nav className="order-last flex w-full items-center justify-between gap-1 rounded-full border-[2.5px] border-foreground bg-card p-1 shadow-hard-sm md:order-none md:ml-auto md:w-auto md:justify-start">
      {NAV.map((item) => {
        const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'rounded-full px-3 py-1.5 text-[15px] font-bold whitespace-nowrap transition-colors md:px-4',
              active ? 'bg-foreground text-background' : 'hover:bg-brand',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

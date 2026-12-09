'use client';

import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';
import { Tooltip, TooltipContent, TooltipTrigger } from '@sheepfold/ui/components/tooltip';
import { cn } from '@sheepfold/ui/lib/utils';
import {
  Bot,
  Cpu,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  RadioTower,
  Trophy,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Badges, NavKey } from '@/lib/checks';

interface NavItem {
  key: NavKey;
  href: string;
  label: string;
  icon: LucideIcon;
}

const NAV: NavItem[][] = [
  [{ key: 'overview', href: '/', label: '总览', icon: LayoutDashboard }],
  [
    { key: 'sources', href: '/sources', label: '信源', icon: RadioTower },
    { key: 'runs', href: '/runs', label: '抓取记录', icon: History },
    { key: 'pipeline', href: '/pipeline', label: '处理流程', icon: Workflow },
  ],
  [{ key: 'agent', href: '/agent', label: 'Agent 记录', icon: Bot }],
  [
    { key: 'competitions', href: '/competitions', label: 'AI 比赛', icon: Trophy },
    { key: 'pc-parts', href: '/pc-parts', label: '配件行情', icon: Cpu },
    { key: 'columns', href: '/columns', label: '专栏状态', icon: Gauge },
  ],
  [{ key: 'login', href: '/login', label: '登录', icon: KeyRound }],
];

const isActive = (item: NavItem, pathname: string) =>
  item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

function useBadges(pathname: string): Badges {
  const [badges, setBadges] = useState<Badges>({});
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/nav', { cache: 'no-store' })
        .then((response) => (response.ok ? (response.json() as Promise<{ badges: Badges }>) : null))
        .then((body) => {
          if (alive && body) setBadges(body.badges);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [pathname]);
  return badges;
}

const BADGE = 'absolute size-2.5 border-2 border-card bg-destructive';

export function Nav() {
  const pathname = usePathname();
  const badges = useBadges(pathname);
  return (
    <>
      <nav
        aria-label="后台导航"
        className="sticky top-0 z-20 hidden h-svh w-[72px] shrink-0 flex-col items-center gap-1.5 border-r-[2.5px] border-foreground bg-card py-4 md:flex"
      >
        <Link
          href="/"
          aria-label="电子羊圈后台"
          className="press mb-3 grid size-11 place-items-center rounded-[13px] border-[2.5px] border-foreground bg-brand shadow-hard-sm [--hard:3px]"
        >
          <PixelSheep className="w-8" />
        </Link>
        {NAV.map((group, g) => (
          <div key={group[0]!.key} className="flex flex-col items-center gap-1">
            {g > 0 ? <span className="rule-dots my-2 h-0.5 w-7" aria-hidden="true" /> : null}
            {group.map((item) => {
              const active = isActive(item, pathname);
              const badge = badges[item.key];
              return (
                <Tooltip key={item.key}>
                  <TooltipTrigger asChild>
                    <Link
                      href={item.href}
                      aria-label={badge ? `${item.label}（${badge}）` : item.label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'grid size-11 place-items-center rounded-full transition-colors active:translate-y-px',
                        active ? 'bg-foreground text-background' : 'hover:bg-brand',
                      )}
                    >
                      <span className="relative">
                        <item.icon className="size-5" strokeWidth={2.25} />
                        {badge ? (
                          <span
                            className={cn(
                              BADGE,
                              '-top-1 -right-1.5',
                              active && 'border-foreground',
                            )}
                          />
                        ) : null}
                      </span>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {item.label}
                    {badge ? `：${badge}` : ''}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        ))}
      </nav>

      <header className="sticky top-0 z-20 border-b-[2.5px] border-foreground bg-background/92 backdrop-blur md:hidden">
        <div className="flex items-center gap-2.5 px-4 pt-3">
          <Link
            href="/"
            className="grid size-8 place-items-center rounded-[10px] border-2 border-foreground bg-brand shadow-[2px_2px_0_var(--foreground)]"
            aria-label="总览"
          >
            <PixelSheep className="w-6" />
          </Link>
          <span className="text-base font-black">电子羊圈后台</span>
        </div>
        <nav aria-label="后台导航" className="flex items-center justify-between px-2 py-2">
          {NAV.map((group, g) => (
            <div key={group[0]!.key} className="flex items-center">
              {g > 0 ? <span className="rule-dots mx-px h-0.5 w-1.5" aria-hidden="true" /> : null}
              {group.map((item) => {
                const active = isActive(item, pathname);
                const badge = badges[item.key];
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-label={badge ? `${item.label}（${badge}）` : item.label}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative grid size-8 place-items-center rounded-full',
                      active && 'bg-foreground text-background',
                    )}
                  >
                    <item.icon className="size-[18px]" strokeWidth={2.25} />
                    {badge ? (
                      <span
                        className={cn(
                          BADGE,
                          'top-0.5 right-0.5',
                          active ? 'border-foreground' : 'border-background',
                        )}
                      />
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </header>
    </>
  );
}

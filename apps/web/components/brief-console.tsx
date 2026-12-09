import type { DailyBrief } from '@sheepfold/db';
import { cn } from '@sheepfold/ui/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';
import { briefDay, clock, fullTime } from '@/lib/time';

function DPad({ previous, next }: { previous: string | null; next: string | null }) {
  const arm = (side: 'left' | 'right', day: string | null) => {
    const base = cn(
      'absolute top-[33px] grid size-[34px] place-items-center rounded-[6px] text-[13px]',
      side === 'left' ? 'left-0' : 'right-0',
    );
    const glyph = side === 'left' ? '◀' : '▶';
    return day ? (
      <Link
        href={`/?date=${day}`}
        aria-label={side === 'left' ? '前一天' : '后一天'}
        className={cn(base, 'transition-colors hover:bg-foreground/15 active:bg-foreground/25')}
      >
        {glyph}
      </Link>
    ) : (
      <span aria-hidden="true" className={cn(base, 'opacity-25')}>
        {glyph}
      </span>
    );
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative size-[100px]">
        <svg viewBox="-3 -3 102 102" aria-hidden="true" className="absolute inset-0 size-full">
          <path
            d="M38 0H58A6 6 0 0 1 64 6V32H90A6 6 0 0 1 96 38V58A6 6 0 0 1 90 64H64V90A6 6 0 0 1 58 96H38A6 6 0 0 1 32 90V64H6A6 6 0 0 1 0 58V38A6 6 0 0 1 6 32H32V6A6 6 0 0 1 38 0Z"
            fill="var(--brand-deep)"
            stroke="var(--foreground)"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <circle
            cx="48"
            cy="48"
            r="9"
            fill="none"
            stroke="var(--foreground)"
            strokeOpacity="0.22"
            strokeWidth="2.5"
          />
        </svg>
        <span
          aria-hidden="true"
          className="absolute top-[6px] left-1/2 -translate-x-1/2 text-[11px] opacity-25"
        >
          ▲
        </span>
        <span
          aria-hidden="true"
          className="absolute bottom-[6px] left-1/2 -translate-x-1/2 text-[11px] opacity-25"
        >
          ▼
        </span>
        {arm('left', previous)}
        {arm('right', next)}
      </div>
      <span className="flex gap-4 text-xs font-bold whitespace-nowrap">
        <span>前一天</span>
        <span>后一天</span>
      </span>
    </div>
  );
}

function FaceButtons() {
  const button = (letter: string, label: string, href: string, className?: string) => (
    <Link href={href} className={cn('flex flex-col items-center gap-1.5', className)}>
      <span className="press grid size-[46px] place-items-center rounded-full border-[3px] border-foreground bg-brand-deep text-lg font-extrabold [--hard:3px] shadow-hard-sm">
        {letter}
      </span>
      <span className="text-xs font-bold">{label}</span>
    </Link>
  );
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex items-start gap-3">
        {button('B', '热点', '/hot', 'mt-6')}
        {button('A', '快讯', '/feed')}
      </div>
      <span aria-hidden="true" className="grid grid-cols-6 gap-[5px]">
        {Array.from({ length: 18 }, (_, index) => (
          <span key={index} className="size-[5px] rounded-full bg-foreground/70" />
        ))}
      </span>
    </div>
  );
}

function Crank() {
  return (
    <div
      aria-hidden="true"
      className="absolute top-[30%] -right-[34px] hidden items-start md:flex lg:hidden xl:flex"
    >
      <span className="mt-4 h-[14px] w-[18px] border-y-[3px] border-r-[3px] border-foreground bg-[#a8a69c]" />
      <span className="relative h-[104px] w-[20px] rounded-[8px] border-[3px] border-foreground bg-[#cfcdc4]">
        <span className="absolute -bottom-[14px] left-1/2 size-[26px] -translate-x-1/2 rounded-full border-[3px] border-foreground bg-brand" />
      </span>
    </div>
  );
}

function Screen({ brief }: { brief: DailyBrief }) {
  return (
    <div className="min-w-0 rounded-[20px] bg-foreground p-2.5">
      <div className="rounded-[11px] bg-lcd px-4 pt-3 pb-5 md:px-5">
        <div className="flex items-center justify-between gap-4 pb-2 text-xs font-bold">
          <span>今日导语</span>
          <span className="flex items-center gap-2 tabular-nums">
            {brief.final ? '终版' : `截至 ${clock(brief.coversUntil)}`}
            <span
              aria-hidden="true"
              className="flex h-3 items-center gap-[2px] border-2 border-foreground p-px"
            >
              {[0, 1, 2].map((cell) => (
                <span
                  key={cell}
                  className={cn('h-full w-1', (brief.final || cell < 2) && 'bg-foreground')}
                />
              ))}
            </span>
          </span>
        </div>
        <div className="dither-50 h-[2px]" />
        <div className="mt-4 grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-4 md:grid-cols-[84px_minmax(0,1fr)] md:gap-5">
          <div className="pt-1">
            <PixelSheep variant="full" wool="var(--lcd)" className="w-[57px] md:w-[76px]" />
            <div className="dither-50-lg mt-[2px] h-2.5 w-full" />
          </div>
          <p className="text-base leading-[1.85] font-medium text-pretty md:text-[17px]">
            {brief.intro}
            <span
              aria-hidden="true"
              className="ml-1.5 inline-block animate-blink text-xs motion-reduce:animate-none"
            >
              ▼
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

function DayPill({ day, children }: { day: string | null; children: ReactNode }) {
  const base =
    'inline-flex items-center gap-1 rounded-full border-[2.5px] border-foreground px-3.5 py-1.5 text-sm font-bold';
  return day ? (
    <Link href={`/?date=${day}`} className={cn('press bg-card shadow-hard-sm', base)}>
      {children}
    </Link>
  ) : (
    <span className={cn('opacity-35', base)}>{children}</span>
  );
}

export function BriefConsole({ brief }: { brief: DailyBrief }) {
  return (
    <header>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="inline-flex -rotate-2 rounded-[12px] border-[2.5px] border-foreground bg-brand px-3.5 py-1 text-[15px] font-black shadow-hard-sm">
            每日简报
          </p>
          <h1 className="mt-4 text-[2rem] leading-[1.1] font-black whitespace-nowrap tabular-nums md:text-[2.875rem]">
            {briefDay(brief.day)}
          </h1>
        </div>
        <div className="flex flex-col items-start gap-3 md:items-end">
          <nav className="flex gap-2 md:hidden lg:flex xl:hidden">
            <DayPill day={brief.previousDay}>
              <ChevronLeft className="size-4" strokeWidth={3} />
              前一天
            </DayPill>
            <DayPill day={brief.nextDay}>
              后一天
              <ChevronRight className="size-4" strokeWidth={3} />
            </DayPill>
          </nav>
          <p className="flex flex-wrap items-center gap-2 pb-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-bold text-background">
              <span
                className={cn('size-2 rounded-full', brief.final ? 'bg-background' : 'bg-brand')}
              />
              {brief.final ? '终版' : '更新中'}
            </span>
            {brief.final
              ? `生成于 ${fullTime(brief.generatedAt)}`
              : `截至 ${clock(brief.coversUntil)}`}
          </p>
        </div>
      </div>
      <div className="relative mt-7 md:mr-10 lg:mr-0 xl:mr-10">
        <Crank />
        <div className="relative grid items-center gap-6 rounded-[34px] border-[3px] border-foreground bg-brand p-4 shadow-hard-xl md:grid-cols-[108px_minmax(0,1fr)_108px] md:p-6 lg:grid-cols-1 xl:grid-cols-[108px_minmax(0,1fr)_108px]">
          <div className="hidden md:block lg:hidden xl:block">
            <DPad previous={brief.previousDay} next={brief.nextDay} />
          </div>
          <Screen brief={brief} />
          <div className="hidden md:block lg:hidden xl:block">
            <FaceButtons />
          </div>
        </div>
      </div>
    </header>
  );
}

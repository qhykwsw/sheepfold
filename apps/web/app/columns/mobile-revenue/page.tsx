import {
  getMobileChart,
  getMobileRevenueBounds,
  getMobileRevenueRanking,
  type MobileChartRow,
  type MobileRevenueRow,
} from '@sheepfold/db';
import {
  MOBILE_CHART_SIZE,
  MOBILE_REVENUE_PERIOD_LABELS,
  mobileGamePath,
  type MobileRevenueWindow,
  resolveMobileRevenueWindow,
  selectableMonths,
} from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { QuerySelect } from '@/components/query-select';
import { QueryTabs } from '@/components/query-tabs';
import { RankChange } from '@/components/rank-change';
import { RevenueSparkline } from '@/components/revenue-sparkline';
import { SectionHeading } from '@/components/section-heading';
import { roughRevenue } from '@/lib/mobile-revenue';
import { getDb } from '@/lib/server';
import { calendarDay } from '@/lib/time';
import { cadenceOf, SCHEDULES } from '@sheepfold/queue/schedules';

export const metadata: Metadata = { title: '手游收入榜' };
export const dynamic = 'force-dynamic';

const TABS = (['yesterday', 'month', 'last_month'] as const).map((value) => ({
  value,
  label: MOBILE_REVENUE_PERIOD_LABELS[value],
}));

function GameIcon({ src, className = 'size-10' }: { src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className={cn('shrink-0 rounded-[24%] border-2 border-foreground bg-lcd', className)}
      loading="lazy"
    />
  ) : (
    <span
      className={cn(
        'dither-25 shrink-0 rounded-[24%] border-2 border-foreground bg-lcd',
        className,
      )}
    />
  );
}

function GameName({
  appId,
  name,
  publisher,
}: {
  appId: string;
  name: string;
  publisher: string | null;
}) {
  return (
    <span className="min-w-0">
      <Link href={mobileGamePath(appId)} className="block truncate font-bold link-ul">
        {name}
      </Link>
      {publisher ? (
        <span className="block truncate text-xs text-subtle-foreground">{publisher}</span>
      ) : null}
    </span>
  );
}

function periodTitle(window: MobileRevenueWindow): string {
  if (window.key === 'yesterday') return `${calendarDay(window.from)}`;
  if (window.key === 'month')
    return `${window.from.slice(0, 7).replace('-', ' 年 ')} 月 1 日至 ${calendarDay(window.to)}`;
  return `${window.from.slice(0, 4)} 年 ${Number(window.from.slice(5, 7))} 月`;
}

const TABLE_COLS =
  'grid-cols-[2.25rem_2.5rem_minmax(0,1fr)_auto] md:grid-cols-[3rem_3.25rem_2.5rem_minmax(0,1fr)_7.5rem_7rem_5rem]';

function PodiumCard({ row }: { row: MobileRevenueRow }) {
  return (
    <li className={cn('frame-lg flex min-w-0 flex-col p-5', row.rank === 1 && 'bg-brand')}>
      <div className="flex items-start justify-between">
        <span className="pixel text-[4rem] leading-[0.8] font-bold">{row.rank}</span>
        <RankChange rank={row.rank} previousRank={row.previousRank} />
      </div>
      <div className="mt-5 flex items-center gap-3.5">
        <GameIcon src={row.iconUrl} className="size-16" />
        <div className="min-w-0">
          <Link href={mobileGamePath(row.appId)} className="text-xl leading-[1.35] font-black hl">
            {row.name}
          </Link>
          {row.publisher ? (
            <p className="mt-0.5 truncate text-[0.8125rem] text-muted-foreground">
              {row.publisher}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">估算收入（元）</p>
          <p className="mt-1 text-[2.125rem] leading-none font-black tabular-nums">
            {roughRevenue(row.revenue)}
          </p>
        </div>
        <span className="rounded-[6px] bg-foreground px-2 py-1 text-xs font-bold text-background">
          {row.chartRank ? `畅销榜第 ${row.chartRank}` : '畅销榜未上榜'}
        </span>
      </div>
      <div className="mt-4 rounded-[12px] border-2 border-foreground bg-lcd px-2 py-1.5">
        <RevenueSparkline data={row.series} strong className="h-14 w-full" />
      </div>
    </li>
  );
}

function RevenueTable({ rows }: { rows: MobileRevenueRow[] }) {
  return (
    <div className="frame overflow-hidden">
      <div
        className={cn(
          'hidden items-center gap-x-4 border-b-[2.5px] border-foreground bg-brand px-5 py-2.5 text-[0.8125rem] font-bold md:grid',
          TABLE_COLS,
        )}
      >
        <span>排名</span>
        <span>变化</span>
        <span />
        <span>游戏</span>
        <span>近 30 天</span>
        <span className="text-right">估算收入（元）</span>
        <span className="text-right">畅销榜</span>
      </div>
      <ol className="[&>li+li]:rule-dots">
        {rows.map((row) => (
          <li
            key={row.appId}
            className={cn(
              'grid items-center gap-x-4 px-5 py-2.5 transition-colors hover:bg-wash',
              TABLE_COLS,
            )}
          >
            <span className="pixel text-base leading-none font-bold md:text-2xl">{row.rank}</span>
            <span className="hidden md:block">
              <RankChange rank={row.rank} previousRank={row.previousRank} />
            </span>
            <GameIcon src={row.iconUrl} />
            <GameName appId={row.appId} name={row.name} publisher={row.publisher} />
            <span className="hidden md:block">
              <RevenueSparkline data={row.series} className="h-8 w-28" />
            </span>
            <span className="text-right font-bold tabular-nums">{roughRevenue(row.revenue)}</span>
            <span className="hidden text-right text-[0.8125rem] text-muted-foreground tabular-nums md:block">
              {row.chartRank ? `第 ${row.chartRank} 名` : '未上榜'}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ChartTable({ rows }: { rows: MobileChartRow[] }) {
  return (
    <ol className="frame mt-5 px-5 [&>li+li]:rule-dots">
      {rows.map((row) => (
        <li
          key={row.appId}
          className="grid grid-cols-[2.25rem_2.5rem_minmax(0,1fr)] items-center gap-x-3 py-2.5"
        >
          <span className="pixel text-base font-bold">{row.rank}</span>
          <GameIcon src={row.iconUrl} />
          <GameName appId={row.appId} name={row.name} publisher={row.publisher} />
        </li>
      ))}
    </ol>
  );
}

export default async function MobileRevenuePage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const db = getDb();
  const [{ p }, bounds] = await Promise.all([searchParams, getMobileRevenueBounds(db)]);

  if (!bounds.lastRevenueDay || !bounds.firstRevenueDay) {
    const chart = bounds.lastRankDay ? await getMobileChart(db, bounds.lastRankDay) : [];
    return (
      <div className="flex max-w-3xl flex-col gap-8">
        <PageHeader
          eyebrow={{ href: '/columns', label: '专栏' }}
          title="手游收入榜"
          description={
            <>
              iOS 中国区游戏畅销榜前 {MOBILE_CHART_SIZE}，{cadenceOf(SCHEDULES.mobileRevenue.cron)}
              更新
            </>
          }
        />
        <section>
          <SectionHeading
            title="畅销榜"
            aside={bounds.lastRankDay ? calendarDay(bounds.lastRankDay) : undefined}
          />
          {chart.length > 0 ? (
            <ChartTable rows={chart} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">畅销榜还在获取中</p>
          )}
        </section>
      </div>
    );
  }

  const window = resolveMobileRevenueWindow(p, bounds.lastRevenueDay);
  const rows = await getMobileRevenueRanking(db, window, window.previous);
  const months = selectableMonths(bounds.firstRevenueDay, bounds.lastRevenueDay).map((month) => ({
    value: month,
    label: `${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月`,
  }));
  const tab =
    window.key === 'yesterday' || window.key === 'last_month'
      ? window.key
      : window.key === 'month'
        ? 'month'
        : '';

  const podium = rows.slice(0, 3);
  const rest = rows.slice(3);
  return (
    <div className="flex max-w-6xl flex-col gap-10">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="手游收入榜"
        description={<>iOS 中国区畅销榜上的游戏，按估算的国内手游收入排名</>}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Suspense>
            <QueryTabs param="p" options={TABS} defaultValue="month" />
          </Suspense>
          {months.length > 0 ? (
            <Suspense>
              <QuerySelect
                param="p"
                options={months}
                placeholder={tab ? '更早的月份' : periodTitle(window)}
              />
            </Suspense>
          ) : null}
        </div>
      </PageHeader>
      <section className="flex flex-col gap-7">
        <SectionHeading size="lg" title={periodTitle(window)} aside={`${rows.length} 款`} />
        {rows.length > 0 ? (
          <>
            <ol className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {podium.map((row) => (
                <PodiumCard key={row.appId} row={row} />
              ))}
            </ol>
            {rest.length > 0 ? <RevenueTable rows={rest} /> : null}
          </>
        ) : (
          <p className="frame py-16 text-center text-sm text-muted-foreground">
            这一期还没有收入估算
          </p>
        )}
      </section>
    </div>
  );
}

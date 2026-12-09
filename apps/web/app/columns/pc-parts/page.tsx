import { cn } from '@sheepfold/ui/lib/utils';
import { listPcPartBoard, type PcPartBoardRow } from '@sheepfold/db';
import {
  PC_PART_BOARD_DAYS,
  PC_PART_CATEGORIES,
  PC_PART_CATEGORY_LABELS,
  PC_PART_PLATFORMS,
  PC_PART_TIER_LABELS,
  PC_PART_TIERS,
  type PcPartCategory,
  pcPartPath,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { PcPartChange } from '@/components/pc-part-change';
import { PcPartSparkline } from '@/components/pc-part-charts';
import { QueryTabs } from '@/components/query-tabs';
import { SectionHeading } from '@/components/section-heading';
import { monthDay } from '@/lib/mini-games';
import { priceText } from '@/lib/pc-parts';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '配件行情' };
export const dynamic = 'force-dynamic';

const CATEGORY_OPTIONS = PC_PART_CATEGORIES.map((value) => ({
  value,
  label: PC_PART_CATEGORY_LABELS[value],
}));

const DESKTOP_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_6rem_repeat(3,4.25rem)_6rem]';

function HeaderRow() {
  return (
    <div
      className={cn(
        'hidden items-baseline gap-x-4 border-b-[2.5px] border-foreground bg-brand px-5 py-2 text-xs font-bold md:grid',
        DESKTOP_COLUMNS,
      )}
    >
      <span>型号</span>
      <span className="text-right">到手价</span>
      <span className="text-right">7 天</span>
      <span className="text-right">30 天</span>
      <span className="text-right">90 天</span>
      <span className="text-right">近 {PC_PART_BOARD_DAYS} 天</span>
    </div>
  );
}

function ModelRow({ row }: { row: PcPartBoardRow }) {
  // 最近几天没采到价格时，涨跌是拿过时的价算的，不显示
  const change7 = row.lowest ? row.change7 : null;
  const change30 = row.lowest ? row.change30 : null;
  const change90 = row.lowest ? row.change90 : null;
  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem] items-center gap-x-3 gap-y-0.5 py-2.5 md:gap-x-4',
        DESKTOP_COLUMNS,
      )}
    >
      <span className="col-start-1 row-start-1 min-w-0 md:col-start-auto md:row-start-auto">
        <Link href={pcPartPath(row.id)} className="font-bold hl">
          {row.name}
        </Link>
      </span>
      <span className="col-start-3 row-start-1 text-right md:col-start-auto md:row-start-auto">
        {row.lowest ? (
          <span className="text-sm font-semibold tabular-nums">{priceText(row.lowest.price)}</span>
        ) : (
          <span className="text-xs text-muted-foreground">暂无价格</span>
        )}
      </span>
      <PcPartChange value={change7} className="hidden text-right text-sm md:block" />
      <PcPartChange value={change30} className="hidden text-right text-sm md:block" />
      <PcPartChange value={change90} className="hidden text-right text-sm md:block" />
      <span className="col-start-2 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
        <PcPartSparkline data={row.series} muted={!row.lowest} />
      </span>
      <span className="col-span-2 col-start-1 row-start-2 text-xs whitespace-nowrap md:hidden">
        <span className="text-subtle-foreground">7 天 </span>
        <PcPartChange value={change7} />
        <span className="ml-3 text-subtle-foreground">30 天 </span>
        <PcPartChange value={change30} />
      </span>
      <span className="col-start-3 row-start-2 text-right text-xs whitespace-nowrap md:hidden">
        <span className="text-subtle-foreground">90 天 </span>
        <PcPartChange value={change90} />
      </span>
    </li>
  );
}

function ModelList({ rows }: { rows: PcPartBoardRow[] }) {
  return (
    <div className="frame mt-4 overflow-hidden">
      <HeaderRow />
      <ol className="px-5 [&>*+*]:rule-dots">
        {rows.map((row) => (
          <ModelRow key={row.id} row={row} />
        ))}
      </ol>
    </div>
  );
}

export default async function PcPartsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const params = await searchParams;
  const category = (PC_PART_CATEGORIES as readonly string[]).includes(params.category ?? '')
    ? (params.category as PcPartCategory)
    : 'cpu';
  const board = await listPcPartBoard(getDb(), new Date());
  const rows = board.filter((row) => row.category === category);
  const active = rows.filter((row) => row.status === 'active');
  const latestDay = board
    .flatMap((row) => PC_PART_PLATFORMS.map((platform) => row.platforms[platform]?.day ?? ''))
    .reduce((latest, day) => (day > latest ? day : latest), '');

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="配件行情"
        description={<>主力电脑配件在京东自营的到手价和走势</>}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Suspense>
            <QueryTabs param="category" options={CATEGORY_OPTIONS} defaultValue="cpu" />
          </Suspense>
          {latestDay ? (
            <span className="text-xs text-subtle-foreground">更新于 {monthDay(latestDay)}</span>
          ) : null}
        </div>
      </PageHeader>

      {active.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">这一类还没有收录型号。</p>
      ) : null}

      {PC_PART_TIERS.map((tier) => {
        const tierRows = active.filter((row) => row.tier === tier);
        if (tierRows.length === 0) return null;
        return (
          <section key={tier}>
            <SectionHeading title={PC_PART_TIER_LABELS[tier]} aside={`${tierRows.length} 个型号`} />
            <ModelList rows={tierRows} />
          </section>
        );
      })}
    </div>
  );
}

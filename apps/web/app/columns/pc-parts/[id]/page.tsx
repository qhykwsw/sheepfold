import { Badge } from '@sheepfold/ui/components/badge';
import { cn } from '@sheepfold/ui/lib/utils';
import { getPcPartDetail, type PcPartListingDetail } from '@sheepfold/db';
import {
  COLUMN_PATHS,
  PC_PART_CATEGORY_LABELS,
  PC_PART_PLATFORM_LABELS,
  PC_PART_COMPARE_DAYS,
  PC_PART_PLATFORMS,
  PC_PART_TIER_LABELS,
  pcPartPriceStats,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactNode } from 'react';
import { Eyebrow } from '@/components/eyebrow';
import { PcPartChange } from '@/components/pc-part-change';
import { PcPartPriceChart } from '@/components/pc-part-charts';
import { SectionHeading } from '@/components/section-heading';
import { monthDay } from '@/lib/mini-games';
import { priceText } from '@/lib/pc-parts';
import { getDb } from '@/lib/server';
import { fullTime } from '@/lib/time';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const detailOf = cache((id: number) => getPcPartDetail(getDb(), id, new Date()));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return detailOf(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load(params);
  return { title: detail ? `${detail.name} · 配件行情` : '配件行情' };
}

const fullDay = (day: string) => `${day.slice(0, 4)} 年 ${monthDay(day)}`;

function Figure({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{children}</dd>
      {note ? <dd className="text-xs text-subtle-foreground">{note}</dd> : null}
    </div>
  );
}

function PriceStats({ detail }: { detail: NonNullable<Awaited<ReturnType<typeof load>>> }) {
  const stats = pcPartPriceStats(detail.series, detail.lowest);
  if (!stats) return null;
  const thisYear = detail.series.at(-1)!.day.slice(0, 4);
  const dayText = (day: string) => (day.startsWith(thisYear) ? monthDay(day) : fullDay(day));
  const months = Math.round(PC_PART_COMPARE_DAYS / 30);
  const items: { label: string; price: number; day: string; className?: string }[] = [
    { label: '最高', ...stats.highest, className: 'text-rise' },
    { label: '最低', ...stats.lowest, className: 'text-fall' },
    ...stats.promos.map((promo) => ({ ...promo, label: `${promo.label}最低` })),
  ];
  return (
    <div className="flex flex-col gap-3 pt-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className={cn('font-semibold tabular-nums', item.className)}>
              {priceText(item.price)}
            </dd>
            <dd className="text-xs text-subtle-foreground">{dayText(item.day)}</dd>
          </div>
        ))}
      </dl>
      {detail.lowest && stats.belowShare !== null ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          当前到手价{' '}
          <span className="font-semibold tabular-nums">{priceText(detail.lowest.price)}</span>
          ，低于近 {months} 个月中{' '}
          <span className="font-semibold tabular-nums">{(stats.belowShare * 100).toFixed(1)}%</span>{' '}
          的日子
        </p>
      ) : null}
    </div>
  );
}

function ListingRow({ listing }: { listing: PcPartListingDetail }) {
  const latest = listing.prices.at(-1);
  const removed = listing.status === 'removed';
  return (
    <li className={cn('flex flex-col gap-1.5 py-3.5', removed && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <Badge variant="secondary">{PC_PART_PLATFORM_LABELS[listing.platform]}</Badge>
        <span className="text-muted-foreground">{listing.shop}</span>
        {removed ? <Badge variant="outline">已不跟</Badge> : null}
      </div>
      <a
        href={listing.url}
        target="_blank"
        rel="noreferrer"
        className="group text-[0.9375rem] leading-relaxed hl"
      >
        {listing.title}
        <ExternalLink className="ml-1 inline size-3 align-baseline text-subtle-foreground group-hover:text-foreground" />
      </a>
      <p className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-sm">
        {latest ? (
          <>
            <span>
              <span className="text-xs text-muted-foreground">到手价 </span>
              <span className="font-semibold tabular-nums">{priceText(latest.finalPrice)}</span>
            </span>
            {latest.price !== latest.finalPrice ? (
              <span>
                <span className="text-xs text-muted-foreground">页面价 </span>
                <span className="text-muted-foreground tabular-nums line-through decoration-subtle-foreground/60">
                  {priceText(latest.price)}
                </span>
              </span>
            ) : null}
            <span
              className={cn(
                'text-xs',
                latest.inStock ? 'text-muted-foreground' : 'text-destructive',
              )}
            >
              {latest.inStock ? '有货' : '无货'}
            </span>
            <span className="text-xs text-subtle-foreground">{monthDay(latest.day)}的价</span>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">还没采到价格</span>
        )}
        {listing.checkedAt ? (
          <span className="text-xs text-subtle-foreground">
            最近开页 {fullTime(listing.checkedAt)}
          </span>
        ) : null}
      </p>
      {removed && listing.removedReason ? (
        <p className="text-xs text-subtle-foreground">不再跟的原因：{listing.removedReason}</p>
      ) : null}
    </li>
  );
}

export default async function PcPartPage({ params }: Props) {
  const detail = await load(params);
  if (!detail) notFound();
  const chartDays = new Set(detail.series.map((point) => point.day));
  const activeListings = detail.listings.filter((listing) => listing.status === 'active').length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle-foreground">
          <Eyebrow href={`${COLUMN_PATHS.pcParts}?category=${detail.category}`}>配件行情</Eyebrow>
          <span>{PC_PART_CATEGORY_LABELS[detail.category]}</span>
          <span>{PC_PART_TIER_LABELS[detail.tier]}</span>
        </div>
        <h1 className="text-[1.75rem] leading-tight font-black md:text-[2.25rem]">{detail.name}</h1>
        {detail.releasedOn || detail.aliases.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {detail.releasedOn ? <span>{fullDay(detail.releasedOn)}上市</span> : null}
            {detail.aliases.length > 0 ? <span>也写作 {detail.aliases.join('、')}</span> : null}
          </div>
        ) : null}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 pt-3 sm:grid-cols-4">
          <Figure
            label="到手价"
            note={detail.lowest ? `${monthDay(detail.lowest.day)}的价` : undefined}
          >
            {detail.lowest ? (
              priceText(detail.lowest.price)
            ) : (
              <span className="font-sans text-base font-normal text-muted-foreground">
                暂无价格
              </span>
            )}
          </Figure>
          <Figure label="7 天涨跌">
            <PcPartChange value={detail.lowest ? detail.change7 : null} />
          </Figure>
          <Figure label="30 天涨跌">
            <PcPartChange value={detail.lowest ? detail.change30 : null} />
          </Figure>
          <Figure label="90 天涨跌">
            <PcPartChange value={detail.lowest ? detail.change90 : null} />
          </Figure>
        </dl>
      </header>

      <section>
        <SectionHeading title="价格走势" aside="近一年" />
        {chartDays.size > 1 ? (
          <div className="pt-4">
            <PcPartPriceChart
              series={PC_PART_PLATFORMS.map((platform) => ({
                platform,
                label: PC_PART_PLATFORM_LABELS[platform],
                points: detail.platformSeries[platform],
              }))}
              listSeries={detail.listSeries}
            />
            <PriceStats detail={detail} />
          </div>
        ) : (
          <p className="pt-4 text-sm text-muted-foreground">
            {chartDays.size === 0 ? '最近一年还没有有货的价格。' : '有两天以上的价格后这里画走势。'}
          </p>
        )}
      </section>

      <section>
        <SectionHeading
          title="跟踪的商品"
          aside={
            detail.listings.length > activeListings
              ? `在跟 ${activeListings} 款，不跟了 ${detail.listings.length - activeListings} 款`
              : `在跟 ${activeListings} 款`
          }
        />
        {detail.listings.length === 0 ? (
          <p className="pt-4 text-sm text-muted-foreground">还没有找到合格的商品。</p>
        ) : (
          <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
            {detail.listings.map((listing) => (
              <ListingRow key={listing.id} listing={listing} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

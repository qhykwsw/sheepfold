import { COLUMN_PATHS, MOBILE_CHART_SIZE } from '@sheepfold/domain';
import { getMobileGameDetail } from '@sheepfold/db';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { Eyebrow } from '@/components/eyebrow';
import { ChartRankHistory, MobileRevenueChart } from '@/components/mobile-revenue-charts';
import { SectionHeading } from '@/components/section-heading';
import { monthLabel, roughRevenue } from '@/lib/mobile-revenue';
import { getDb } from '@/lib/server';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ appId: string }> };

const detailOf = cache((appId: string) => getMobileGameDetail(getDb(), appId));

async function load(params: Props['params']) {
  const { appId } = await params;
  return /^\d{1,12}$/.test(appId) ? detailOf(appId) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load(params);
  return { title: detail ? `${detail.game.name} · 手游收入榜` : '手游收入榜' };
}

export default async function MobileGamePage({ params }: Props) {
  const detail = await load(params);
  if (!detail) notFound();
  const { game, daily, monthly, ranks, chartRank } = detail;
  const latestMonth = monthly.at(-1);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <header className="flex items-start gap-4">
        {game.iconUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={game.iconUrl} alt="" className="size-16 shrink-0 rounded-[22%] bg-muted" />
        ) : (
          <span className="size-16 shrink-0 rounded-[22%] bg-muted" />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle-foreground">
            <Eyebrow href={COLUMN_PATHS.mobileRevenue}>手游收入榜</Eyebrow>
            {game.publisher ? <span>{game.publisher}</span> : null}
          </div>
          <h1 className="mt-2 text-[1.75rem] leading-tight font-black md:text-[2.25rem]">
            {game.name}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="tabular-nums">
              {chartRank ? `畅销榜第 ${chartRank} 名` : `目前不在畅销榜前 ${MOBILE_CHART_SIZE}`}
            </span>
            {game.url ? (
              <a
                href={game.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
              >
                App Store
                <ExternalLink className="size-3.5" />
              </a>
            ) : null}
          </p>
        </div>
      </header>

      {daily.length > 0 ? (
        <section>
          <SectionHeading
            title="每天的收入估算"
            aside={
              latestMonth
                ? `${monthLabel(latestMonth.month)}至今 ${roughRevenue(latestMonth.revenue)}`
                : undefined
            }
          />
          <div className="pt-4">
            <MobileRevenueChart data={daily} />
          </div>
        </section>
      ) : null}

      {monthly.length > 0 ? (
        <section>
          <SectionHeading title="每月合计" />
          <div className="frame mt-4 overflow-hidden">
            <table className="w-full text-sm [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
              <thead>
                <tr className="border-b-[2.5px] border-foreground bg-brand text-left text-xs">
                  <th className="py-2.5 font-bold">月份</th>
                  <th className="py-2.5 text-right font-bold">收入估算</th>
                  <th className="py-2.5 text-right font-bold">当月收入榜名次</th>
                </tr>
              </thead>
              <tbody className="[&>tr+tr]:rule-dots">
                {[...monthly].reverse().map((row) => (
                  <tr key={row.month}>
                    <td className="py-2">
                      {monthLabel(row.month)}
                      {row.days < 28 ? (
                        <span className="ml-2 text-xs text-subtle-foreground">{row.days} 天</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums">
                      {roughRevenue(row.revenue)}
                    </td>
                    <td className="py-2 text-right text-muted-foreground tabular-nums">
                      {row.rank}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {ranks.length > 1 ? (
        <section>
          <SectionHeading title="畅销榜名次" />
          <div className="pt-4">
            <ChartRankHistory data={ranks} />
          </div>
        </section>
      ) : null}

      {daily.length === 0 ? (
        <p className="text-sm text-muted-foreground">这款游戏还没有收入估算。</p>
      ) : null}
    </div>
  );
}

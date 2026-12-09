import { Badge } from '@sheepfold/ui/components/badge';
import { Button } from '@sheepfold/ui/components/button';
import { getMiniGameDetail } from '@sheepfold/db';
import {
  COLUMN_PATHS,
  GRAVITY_RANK_URLS,
  MINI_GAME_CHART_KEYS,
  MINI_GAME_PLATFORM_LABELS,
  type MiniGameChart,
  miniGameChartName,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { Eyebrow } from '@/components/eyebrow';
import { MiniGameCountChart, MiniGameRankChart } from '@/components/mini-game-charts';
import { MiniGameIcon } from '@/components/mini-game-icon';
import { SectionHeading } from '@/components/section-heading';
import { monthDay } from '@/lib/mini-games';
import { getDb } from '@/lib/server';
import { calendarDay, fullTime } from '@/lib/time';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const detailOf = cache((id: number) => getMiniGameDetail(getDb(), id, new Date()));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return detailOf(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load(params);
  return { title: detail ? `${detail.game.name} · 小游戏` : '小游戏' };
}

export default async function MiniGamePage({ params }: Props) {
  const detail = await load(params);
  if (!detail) notFound();
  const { game, listings, ranks, samples } = detail;
  const platforms = [...new Set(listings.map((listing) => listing.platform))];
  const taptap = listings.find((listing) => listing.platform === 'taptap');

  const charts = MINI_GAME_CHART_KEYS.flatMap((chart) => {
    const points = ranks.filter((row) => row.chart === chart);
    return points.length > 0 ? [{ chart, points }] : [];
  });
  const days = new Set(ranks.map((row) => row.day));
  const followers = samples.flatMap((s) =>
    s.followers === null ? [] : [{ day: s.day, value: s.followers }],
  );
  const reviews = samples.flatMap((s) =>
    s.reviews === null ? [] : [{ day: s.day, value: s.reviews }],
  );
  const latest = samples.at(-1);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle-foreground">
          <Eyebrow href={COLUMN_PATHS.miniGames}>小游戏</Eyebrow>
          {game.developer ? <span>{game.developer}</span> : null}
        </div>
        <div className="flex items-center gap-4">
          <MiniGameIcon
            name={game.name}
            src={game.iconUrl}
            className="size-14 text-2xl md:size-16 md:text-3xl"
          />
          <h1 className="min-w-0 text-[1.75rem] leading-tight font-black md:text-[2.25rem]">
            {game.name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {platforms.map((platform) => (
            <Badge key={platform} variant="secondary">
              {MINI_GAME_PLATFORM_LABELS[platform]}
            </Badge>
          ))}
          {game.aiMade ? <Badge variant="outline">AI 做的</Badge> : null}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {game.tags.length > 0 ? (
            <>
              <dt>标签</dt>
              <dd>{game.tags.join('、')}</dd>
            </>
          ) : null}
          {listings.map((listing) =>
            listing.developer && listing.developer !== game.developer ? (
              <div key={`${listing.platform}-dev`} className="contents">
                <dt>{MINI_GAME_PLATFORM_LABELS[listing.platform]}上的厂商</dt>
                <dd>{listing.developer}</dd>
              </div>
            ) : null,
          )}
          {taptap?.releasedOn ? (
            <>
              <dt>TapTap 首发</dt>
              <dd>{calendarDay(taptap.releasedOn)}</dd>
            </>
          ) : null}
          <dt>首次收录</dt>
          <dd>{fullTime(game.firstSeenAt)}</dd>
        </dl>
        <div className="flex flex-wrap gap-2 pt-1">
          {listings.map((listing) =>
            listing.url ? (
              <Button key={listing.platformId} size="sm" variant="outline" asChild>
                <a href={listing.url} target="_blank" rel="noreferrer">
                  {MINI_GAME_PLATFORM_LABELS[listing.platform]} 页面
                  <ExternalLink />
                </a>
              </Button>
            ) : listing.platform !== 'taptap' ? (
              <Button key={listing.platformId} size="sm" variant="outline" asChild>
                <a href={GRAVITY_RANK_URLS[listing.platform]} target="_blank" rel="noreferrer">
                  {MINI_GAME_PLATFORM_LABELS[listing.platform]}官方榜单（引力引擎）
                  <ExternalLink />
                </a>
              </Button>
            ) : null,
          )}
        </div>
        {listings.some((listing) => listing.platform !== 'taptap') ? (
          <p className="text-xs text-subtle-foreground">在微信、抖音里搜索名字打开</p>
        ) : null}
      </header>

      <section>
        <SectionHeading title="榜单名次" aside="近 60 天" />
        {charts.length === 0 ? (
          <p className="pt-4 text-sm text-muted-foreground">最近 60 天没有上过收录的榜。</p>
        ) : (
          <>
            <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
              {charts.map(({ chart, points }) => {
                const last = points.at(-1)!;
                const best = Math.min(...points.map((p) => p.rank));
                return (
                  <li
                    key={chart}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm"
                  >
                    <span>{miniGameChartName(chart as MiniGameChart)}</span>
                    <span className="text-muted-foreground">
                      {monthDay(last.day)} 第{' '}
                      <span className="font-semibold text-foreground tabular-nums">
                        {last.rank}
                      </span>{' '}
                      名
                      {points.length > 1 ? (
                        <>
                          ，最好第 <span className="tabular-nums">{best}</span> 名
                        </>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            {days.size > 1 ? (
              <div className="pt-4">
                <MiniGameRankChart
                  series={charts.map(({ chart, points }) => ({
                    key: chart,
                    label: miniGameChartName(chart),
                    points,
                  }))}
                />
              </div>
            ) : (
              <p className="pt-2 text-xs text-subtle-foreground">有两天以上的名次后这里画走势。</p>
            )}
          </>
        )}
      </section>

      {latest ? (
        <section>
          <SectionHeading title="TapTap 上的数字" aside={monthDay(latest.day)} />
          <dl className="grid grid-cols-2 gap-4 pt-4 sm:grid-cols-4">
            {[
              { label: '关注', value: latest.followers },
              { label: '评价', value: latest.reviews },
              ...(latest.reservations ? [{ label: '预约', value: latest.reservations }] : []),
            ].map((item) => (
              <div key={item.label} className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {item.value === null ? '—' : item.value.toLocaleString('en-US')}
                </dd>
              </div>
            ))}
            <div className="flex flex-col gap-1">
              <dt className="text-xs text-muted-foreground">评分</dt>
              <dd className="text-xl font-semibold tabular-nums">{latest.rating ?? '—'}</dd>
            </div>
          </dl>
          {followers.length > 1 ? (
            <div className="flex flex-col gap-6 pt-6">
              <div>
                <h3 className="pb-2 text-sm text-muted-foreground">关注数</h3>
                <MiniGameCountChart data={followers} name="关注数" />
              </div>
              {reviews.length > 1 ? (
                <div>
                  <h3 className="pb-2 text-sm text-muted-foreground">评价数</h3>
                  <MiniGameCountChart data={reviews} name="评价数" />
                </div>
              ) : null}
            </div>
          ) : (
            <p className="pt-3 text-xs text-subtle-foreground">
              每天记一次，有两天以上的数据后这里画走势。
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}

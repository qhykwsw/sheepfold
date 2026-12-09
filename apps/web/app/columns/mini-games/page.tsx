import { cn } from '@sheepfold/ui/lib/utils';
import { getMiniGameCharts, type MiniGameChartList, type MiniGameChartRow } from '@sheepfold/db';
import {
  MINI_GAME_CHARTS,
  MINI_GAME_PLATFORM_LABELS,
  MINI_GAME_PLATFORMS,
  type MiniGameChart,
  miniGameChartsOf,
  miniGamePath,
  type MiniGamePlatform,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { MiniGameIcon } from '@/components/mini-game-icon';
import { PageHeader } from '@/components/page-header';
import { QueryTabs } from '@/components/query-tabs';
import { QueryToggle } from '@/components/query-toggle';
import { RankChange } from '@/components/rank-change';
import { FrameCard } from '@/components/frame-card';
import { monthDay } from '@/lib/mini-games';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '小游戏' };
export const dynamic = 'force-dynamic';

const PLATFORM_OPTIONS = MINI_GAME_PLATFORMS.map((value) => ({
  value,
  label: MINI_GAME_PLATFORM_LABELS[value],
}));

function ChartRow({
  row,
  position,
  taptap,
}: {
  row: MiniGameChartRow;
  position: number;
  taptap: boolean;
}) {
  const meta = [taptap ? `总榜第 ${row.rank}` : null, row.developer, row.aiMade ? 'AI 做的' : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <li>
      <Link
        href={miniGamePath(row.gameId)}
        className="group grid grid-cols-[1.75rem_2.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 py-2"
      >
        <span className="text-right text-sm font-bold text-subtle-foreground tabular-nums">
          {position}
        </span>
        <MiniGameIcon name={row.name} src={row.iconUrl} className="size-9 text-sm" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
            {row.name}
          </span>
          {meta ? (
            <span className="block truncate text-xs text-subtle-foreground">{meta}</span>
          ) : null}
        </span>
        <span className="text-xs tabular-nums">
          <RankChange rank={row.rank} previousRank={row.previousRank} />
        </span>
      </Link>
    </li>
  );
}

function ChartColumn({
  chart,
  list,
  hideAi,
}: {
  chart: MiniGameChart;
  list: MiniGameChartList | undefined;
  hideAi: boolean;
}) {
  const games = list?.games ?? [];
  const rows = hideAi ? games.filter((row) => !row.aiMade) : games;
  const taptap = MINI_GAME_CHARTS[chart].platform === 'taptap';
  return (
    <FrameCard
      title={MINI_GAME_CHARTS[chart].label}
      aside={list ? `${monthDay(list.day)} · ${rows.length} 款` : undefined}
      className="min-w-0"
    >
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {games.length === 0 ? '这个榜还在获取中。' : '这个榜上都是 AI 做的。'}
        </p>
      ) : (
        <ol className="[&>*+*]:rule-dots">
          {rows.map((row, index) => (
            <ChartRow key={row.platformId} row={row} position={index + 1} taptap={taptap} />
          ))}
        </ol>
      )}
    </FrameCard>
  );
}

export default async function MiniGamesPage({
  searchParams,
}: {
  searchParams: Promise<{ platform?: string; noai?: string }>;
}) {
  const params = await searchParams;
  const platform = (MINI_GAME_PLATFORMS as readonly string[]).includes(params.platform ?? '')
    ? (params.platform as MiniGamePlatform)
    : 'taptap';
  const charts = miniGameChartsOf(platform);
  const hideAi = platform === 'taptap' && params.noai === '1';
  const lists = await getMiniGameCharts(getDb());

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="小游戏"
        description={<>TapTap、微信、抖音上点开就玩的小游戏</>}
      >
        <div className="flex flex-col gap-2">
          <Suspense>
            <QueryTabs
              param="platform"
              options={PLATFORM_OPTIONS}
              defaultValue="taptap"
              resets={['noai']}
            />
          </Suspense>
        </div>
      </PageHeader>

      {platform === 'taptap' ? (
        <div className="-mb-4 flex items-center gap-3">
          <Suspense>
            <QueryToggle param="noai">不看 AI 做的</QueryToggle>
          </Suspense>
        </div>
      ) : null}

      <div
        className={cn(
          'grid gap-6 md:grid-cols-2',
          charts.length >= 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3',
        )}
      >
        {charts.map((chart) => (
          <ChartColumn
            key={chart}
            chart={chart}
            list={lists.find((list) => list.chart === chart)}
            hideAi={hideAi}
          />
        ))}
      </div>
    </div>
  );
}

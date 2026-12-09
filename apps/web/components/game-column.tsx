import { listColumnGames } from '@sheepfold/db';
import {
  DEFAULT_RELEASE_WINDOW,
  GAME_NEW_DAYS,
  GAME_RECENT_DAYS,
  isNewlyListed,
  isNewRelease,
  parseReleaseWindow,
  RELEASE_WINDOWS,
  releaseWindowLabel,
  releaseWindowParam,
  type ColumnGameKind,
} from '@sheepfold/domain';
import { Suspense, type ReactNode } from 'react';
import { GameCard } from '@/components/game-card';
import { PageHeader } from '@/components/page-header';
import { QueryTabs } from '@/components/query-tabs';
import { QueryToggle } from '@/components/query-toggle';
import { SectionHeading } from '@/components/section-heading';
import { GAME_COLUMNS } from '@/lib/games';
import { getDb } from '@/lib/server';

const WINDOW_OPTIONS = RELEASE_WINDOWS.map((window) => ({
  value: releaseWindowParam(window),
  label: window === null ? '不限发售时间' : `${releaseWindowLabel(window)}内新作`,
}));

export async function GameColumn({
  kind,
  params,
  description,
  empty,
}: {
  kind: ColumnGameKind;
  params: { within?: string; new?: string };
  description: ReactNode;
  empty: string;
}) {
  const window = parseReleaseWindow(params.within);
  const onlyNew = params.new === '1';
  const now = new Date();
  const { current, recent } = await listColumnGames(getDb(), kind, now);
  const inWindow = <T extends Parameters<typeof isNewRelease>[0]>(games: T[]) =>
    games.filter((g) => isNewRelease(g, window, now));
  const shown = inWindow(current).filter((g) => !onlyNew || isNewlyListed(g.firstListedAt, now));
  const recentShown = inWindow(recent);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <PageHeader
          eyebrow={{ href: '/columns', label: '专栏' }}
          title={GAME_COLUMNS[kind].title}
          description={description}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Suspense>
            <QueryTabs
              param="within"
              options={WINDOW_OPTIONS}
              defaultValue={releaseWindowParam(DEFAULT_RELEASE_WINDOW)}
            />
          </Suspense>
          <Suspense>
            <QueryToggle param="new">只看新上榜</QueryToggle>
          </Suspense>
        </div>
      </div>

      <section className="flex flex-col">
        <SectionHeading title="当前热点" />
        {shown.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {onlyNew ? `最近 ${GAME_NEW_DAYS} 天没有新上榜的游戏。` : empty}
          </p>
        ) : (
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            {shown.map((game, index) => (
              <GameCard key={game.id} game={game} rank={index + 1} now={now} />
            ))}
          </div>
        )}
      </section>

      {!onlyNew && recentShown.length > 0 ? (
        <section className="flex flex-col">
          <SectionHeading title={`近 ${GAME_RECENT_DAYS} 天上过榜`} />
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            {recentShown.map((game) => (
              <GameCard key={game.id} game={game} now={now} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

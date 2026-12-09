import {
  getMiniGameCharts,
  listGiveaways,
  listIndieGames,
  listMajorGames,
  type ColumnGameCard,
} from '@sheepfold/db';
import {
  COLUMN_PATHS,
  DEFAULT_RELEASE_WINDOW,
  gamePath,
  gameSignalText,
  isNewRelease,
  MINI_GAME_MAIN_CHARTS,
  MINI_GAME_PLATFORMS,
  miniGameChartName,
  miniGamePath,
  type ColumnGameKind,
} from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import { GameCover } from '@/components/game-cover';
import { MiniGameIcon } from '@/components/mini-game-icon';
import { countdown, daysLeft } from '@/lib/competitions';
import { coverOf, GAME_COLUMNS } from '@/lib/games';
import { getDb } from '@/lib/server';
import { Cover, Empty, FILL_ITEM, FILL_LIST, Panel } from './panel';

const GAME_ROWS = 4;
const GIVEAWAY_TILES = 4;
const MINI_ROWS = 2;

export async function GamesPanel({ domain, kind }: { domain: string; kind: ColumnGameKind }) {
  const now = new Date();
  const board = await (kind === 'major' ? listMajorGames : listIndieGames)(getDb(), now);
  const fresh: readonly ColumnGameCard[] = board.current.filter((game) =>
    isNewRelease(game, DEFAULT_RELEASE_WINDOW, now),
  );
  const column = GAME_COLUMNS[kind];
  return (
    <Panel
      href={column.path}
      domain={domain}
      title={column.title}
      note={`新作 ${fresh.length} 款在榜`}
      className="lg:col-span-4"
    >
      {fresh.length === 0 ? (
        <Empty>现在还没有达到标准的{column.title}</Empty>
      ) : (
        <ol className={cn(FILL_LIST, 'gap-3')}>
          {fresh.slice(0, GAME_ROWS).map((game, index) => {
            const hot = game.signals.find((signal) => signal.qualified);
            return (
              <li key={game.id} className={FILL_ITEM}>
                <Link
                  href={gamePath(game)}
                  className="group grid grid-cols-[1.25rem_6rem_minmax(0,1fr)] items-center gap-3"
                >
                  <span className="text-lg font-black text-subtle-foreground/70">{index + 1}</span>
                  <GameCover game={coverOf(game)} size="sm" className="w-24" />
                  <span className="min-w-0">
                    <span className="block truncate font-bold decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
                      {game.nameZh ?? game.name}
                    </span>
                    {hot ? (
                      <span className="block truncate tabular-nums text-xs text-muted-foreground">
                        {gameSignalText(hot.signal, hot.value)}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

export async function MiniGamesPanel({ domain }: { domain: string }) {
  const charts = await getMiniGameCharts(getDb());
  const top = MINI_GAME_PLATFORMS.flatMap((platform) => {
    const list = charts.find((chart) => chart.chart === MINI_GAME_MAIN_CHARTS[platform]);
    return list
      ? list.games.slice(0, MINI_ROWS).map((game) => ({ ...game, chart: list.chart }))
      : [];
  });
  return (
    <Panel
      href={COLUMN_PATHS.miniGames}
      domain={domain}
      title="小游戏"
      note={`各平台主榜前 ${MINI_ROWS} 名`}
      className="lg:col-span-4"
    >
      {top.length === 0 ? (
        <Empty>榜单还在获取中</Empty>
      ) : (
        <ol className={cn(FILL_LIST, 'gap-2')}>
          {top.map((game) => (
            <li key={`${game.chart}-${game.platformId}`} className={FILL_ITEM}>
              <Link
                href={miniGamePath(game.gameId)}
                className="group grid grid-cols-[1.25rem_1.75rem_minmax(0,1fr)_auto] items-center gap-3 text-sm"
              >
                <span className="font-bold text-subtle-foreground tabular-nums">
                  {game.position}
                </span>
                <MiniGameIcon name={game.name} src={game.iconUrl} className="size-7 text-xs" />
                <span className="truncate font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
                  {game.name}
                </span>
                <span className="text-xs text-subtle-foreground">
                  {miniGameChartName(game.chart)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

export async function FreebiesPanel({ domain }: { domain: string }) {
  const now = new Date();
  const giveaways = await listGiveaways(getDb(), now);
  return (
    <Panel
      href={COLUMN_PATHS.freebies}
      domain={domain}
      title="喜加一"
      note={`正在免费 ${giveaways.active.length} 款，即将 ${giveaways.upcoming.length} 款`}
      className="lg:col-span-4"
    >
      {giveaways.active.length === 0 ? (
        <Empty>眼下没有限时免费的游戏</Empty>
      ) : (
        <ul className="grid flex-1 grid-cols-2 content-center gap-3">
          {giveaways.active.slice(0, GIVEAWAY_TILES).map((giveaway) => (
            <li key={giveaway.id} className="min-w-0">
              <Cover src={giveaway.imageUrl} className="aspect-[2/1] w-full" />
              <span className="mt-1 block truncate text-sm font-medium">{giveaway.title}</span>
              <span className="block truncate tabular-nums text-xs text-subtle-foreground">
                {giveaway.endsAt
                  ? `${countdown(daysLeft({ closesAt: giveaway.endsAt }, now))}结束`
                  : '长期'}
                {giveaway.worth && giveaway.worth !== '0' ? ` · 原价 ${giveaway.worth}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

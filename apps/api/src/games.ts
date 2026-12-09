import {
  getGameDetail,
  listIndieGames,
  listMajorGames,
  type Database,
  type GameDetail,
} from '@sheepfold/db';
import {
  gameColumn,
  gamePath,
  gameSignalText,
  isNewlyListed,
  isNewRelease,
  itemPath,
  releaseLabel,
  type ColumnGameKind,
} from '@sheepfold/domain';

// RAWG 的条款只允许它的图在本站页面上用，不经接口转给别人
function publicGame(game: GameDetail['game']) {
  const {
    nameKeys: _nameKeys,
    coverCheckedAt: _cover,
    blurbAt: _blurb,
    steamCheckedAt: _steam,
    lastSeenOnSteamAt: _seen,
    followersCheckedAt: _followers,
    evaluatedAt: _evaluated,
    ...rest
  } = game;
  return rest.imageSource === 'rawg' ? { ...rest, imageUrl: null, imageSource: null } : rest;
}

export async function listColumnGames(
  db: Database,
  link: (path: string) => string,
  kind: ColumnGameKind,
  window: number | null,
  onlyNew: boolean,
) {
  const now = new Date();
  const all = await (kind === 'major' ? listMajorGames : listIndieGames)(db, now);
  const inWindow = <T extends (typeof all.current)[number]>(games: T[]) =>
    games.filter((g) => isNewRelease(g, window, now));
  const current = inWindow(all.current).filter(
    (g) => !onlyNew || isNewlyListed(g.firstListedAt, now),
  );
  const recent = onlyNew ? [] : inWindow(all.recent);
  const card = (game: (typeof current)[number]) => ({
    id: game.id,
    isNew: isNewlyListed(game.firstListedAt, now),
    name: game.name,
    nameZh: game.nameZh,
    steamAppId: game.steamAppId,
    ...(kind === 'major'
      ? {
          developers: game.developers,
          publishers: game.publishers,
          majorStudio: game.majorStudio,
          studio: game.judgeReason,
        }
      : {}),
    status: game.status,
    releaseDate: game.releaseDate,
    releasedOn: game.releasedOn,
    release: releaseLabel(game, now),
    blurb: game.blurb,
    buzz: game.buzz,
    hot: game.signals.filter((s) => s.qualified).map((s) => gameSignalText(s.signal, s.value)),
    signals: game.signals,
    firstListedAt: game.firstListedAt,
    lastListedAt: game.lastListedAt,
    link: link(gamePath({ id: game.id, kind })),
  });
  return { current: current.map(card), recent: recent.map(card) };
}

export async function getColumnGame(
  db: Database,
  link: (path: string) => string,
  kind: ColumnGameKind,
  id: number,
) {
  const detail = await getGameDetail(db, id, new Date());
  if (!detail || gameColumn(detail.game.kind) !== kind) return null;
  return {
    game: { ...publicGame(detail.game), link: link(gamePath(detail.game)) },
    samples: detail.samples,
    mentions: detail.mentions.map((m) => ({ ...m, link: link(itemPath(m.id)) })),
  };
}

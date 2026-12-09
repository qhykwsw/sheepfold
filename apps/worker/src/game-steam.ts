import {
  findSteamAppsByNameKeys,
  findSteamAppsContainingNameKeys,
  getSteamAppsByIds,
  listGameItemTexts,
  listGameReports,
  markSteamChecked,
  saveGameKind,
  saveSteamGame,
} from '@sheepfold/db';
import {
  gameNameKey,
  gameNameKeys,
  pickSteamCandidate,
  steamAppIdsIn,
  type SteamCandidate,
  steamTypeReason,
} from '@sheepfold/domain';
import {
  fetchSteamApp,
  searchSteamSuggestions,
  type SteamApp,
  type SteamSuggestion,
} from '@sheepfold/sources/columns';
import { classifyGame } from './game-kinds';
import type { GameDeps } from './game-deps';

const MAX_SEARCH_NAMES = 3;
const MAX_VERIFY_CANDIDATES = 5;
const REPORTS_FOR_MATCH = 5;
const MIN_PARTIAL_LATIN = 6;
const MIN_PARTIAL_CJK = 3;
const MAX_PARTIAL_CANDIDATES = 20;

export interface SteamMatch {
  appId: number;
  via: 'link' | 'catalog' | 'search' | 'partial';
  app: SteamApp;
}

export interface MatchReport {
  title: string;
  summary: string | null;
  at: Date;
}

interface MatchGame {
  id: number;
  name: string;
  nameZh: string | null;
  aliases: readonly string[];
  createdAt: Date;
}

async function fullGame(deps: GameDeps, app: SteamApp | null): Promise<SteamApp | null> {
  if (app?.type !== 'demo' || !app.fullGameAppId) return app;
  const full = await fetchSteamApp(app.fullGameAppId, deps.ctx);
  return full ? { ...full, demoAppIds: [...new Set([...full.demoAppIds, app.appId])] } : app;
}

export async function importSteamApp(
  deps: GameDeps,
  appId: number,
  now: Date,
  options: { gameId?: number; seenOnSteam?: boolean; app?: SteamApp; reclassify?: boolean },
): Promise<number | undefined> {
  try {
    const app = options.app ?? (await fullGame(deps, await fetchSteamApp(appId, deps.ctx)));
    if (!app) {
      if (options.gameId !== undefined) await markSteamChecked(deps.db, options.gameId, now);
      return undefined;
    }
    const { id, kind } = await saveSteamGame(deps.db, app, now, options);
    if (app.type !== 'game') {
      await saveGameKind(deps.db, id, {
        kind: 'other',
        majorStudio: null,
        reason: steamTypeReason(app.type),
      });
    } else if (kind === null || options.reclassify) {
      await classifyGame(deps, id);
    }
    return id;
  } catch (error) {
    deps.logger.warn({ appId, err: error }, 'Steam 应用收录失败');
    return undefined;
  }
}

const keysOf = (game: MatchGame) => gameNameKeys(game.name, game.nameZh, ...game.aliases);

export async function findSteamMatch(
  deps: GameDeps,
  game: MatchGame,
  options: { reports?: readonly MatchReport[] } = {},
): Promise<SteamMatch | null> {
  const keys = keysOf(game);
  if (keys.length === 0) return null;

  const linked = await matchByLinks(deps, game, keys);
  if (linked) return linked;

  let via: SteamMatch['via'] = 'catalog';
  let candidates: (SteamCandidate & { description?: string | null })[] = (
    await findSteamAppsByNameKeys(deps.db, keys)
  ).map((row) => ({
    appId: row.appId,
    name: row.name,
    developers: row.developers,
    publishers: row.publishers,
    releasedOn: row.releasedOn,
    reviewCount: row.reviewCount,
  }));
  if (candidates.length === 0) {
    via = 'search';
    candidates = await searchByName(deps, game, keys);
  }
  if (candidates.length === 0) {
    via = 'partial';
    const partialKeys = keys.filter((key) =>
      /\p{Script=Han}/u.test(key)
        ? [...key].length >= MIN_PARTIAL_CJK
        : key.length >= MIN_PARTIAL_LATIN,
    );
    candidates = (
      await findSteamAppsContainingNameKeys(deps.db, partialKeys, MAX_PARTIAL_CANDIDATES)
    ).map((row) => ({
      appId: row.appId,
      name: row.name,
      developers: row.developers,
      publishers: row.publishers,
      releasedOn: row.releasedOn,
      reviewCount: row.reviewCount,
    }));
  }
  if (candidates.length === 0) return null;

  const reports =
    options.reports?.slice(0, REPORTS_FOR_MATCH) ??
    (await listGameReports(deps.db, game.id, REPORTS_FOR_MATCH));
  const choice = pickSteamCandidate(candidates, {
    reportText: reports.map((r) => `${r.title}\n${r.summary ?? ''}`).join('\n'),
    reportedAt: reports[0]?.at ? new Date(reports[0].at) : game.createdAt,
  });
  // 按名字包含找到的名字本来就不一样，发售日、开发商这些挑法不可靠，按评测数取前几个都交给模型
  const shortlist = (
    via === 'partial' ? candidates : 'picked' in choice ? [choice.picked] : choice.tied
  ).slice(0, MAX_VERIFY_CANDIDATES);
  if (!deps.llm) {
    if (!('picked' in choice) || via === 'partial') return null;
    const app = await fullGame(deps, await fetchSteamApp(choice.picked.appId, deps.ctx));
    return app?.type === 'game' ? { appId: app.appId, via, app } : null;
  }

  const apps = (
    await Promise.all(shortlist.map(async (c) => fetchSteamApp(c.appId, deps.ctx)))
  ).filter((app): app is SteamApp => app?.type === 'game');
  if (apps.length === 0) return null;
  const index = await deps.llm.matchGameEntry({
    target: 'steam',
    name: game.name,
    nameZh: game.nameZh,
    aliases: game.aliases,
    reports: reports.map((r) => ({ title: r.title, summary: r.summary })),
    candidates: apps.map((app) => ({
      name: app.nameZh ? `${app.nameZh}（${app.name}）` : app.name,
      developers: app.developers,
      publishers: app.publishers,
      release: app.releaseDate,
      description: app.description,
    })),
  });
  const app = index === null ? null : apps[index];
  return app ? { appId: app.appId, via, app } : null;
}

async function matchByLinks(
  deps: GameDeps,
  game: MatchGame,
  keys: readonly string[],
): Promise<SteamMatch | null> {
  const texts = await listGameItemTexts(deps.db, game.id);
  const appIds = [
    ...steamAppIdsIn(
      texts
        .flatMap((t) => [t.url, t.body, t.content])
        .filter(Boolean)
        .join('\n'),
    ),
  ];
  if (appIds.length === 0) return null;
  const catalog = await getSteamAppsByIds(deps.db, appIds);
  const named = (names: readonly (string | null)[]) =>
    names.some((name) => name && keys.includes(gameNameKey(name)));
  const fromCatalog = catalog.find((row) => named([row.name, row.nameEn]));
  const tryIds = fromCatalog ? [fromCatalog.appId] : appIds.slice(0, 3);
  for (const appId of tryIds) {
    const app = await fullGame(deps, await fetchSteamApp(appId, deps.ctx));
    if (app?.type === 'game' && named([app.name, app.nameZh]))
      return { appId: app.appId, via: 'link', app };
  }
  return null;
}

async function searchByName(
  deps: GameDeps,
  game: MatchGame,
  keys: readonly string[],
): Promise<SteamSuggestion[]> {
  const names = [game.name, game.nameZh, ...game.aliases].filter(
    (name, index, all): name is string =>
      !!name && all.findIndex((n) => n && gameNameKey(n) === gameNameKey(name)) === index,
  );
  const found = new Map<number, SteamSuggestion>();
  for (const name of names.slice(0, MAX_SEARCH_NAMES)) {
    try {
      for (const hit of await searchSteamSuggestions(name, deps.ctx)) {
        if (keys.includes(gameNameKey(hit.name))) found.set(hit.appId, hit);
      }
    } catch (error) {
      deps.logger.warn({ name, err: error }, 'Steam 商店搜索失败');
      break;
    }
  }
  return [...found.values()];
}

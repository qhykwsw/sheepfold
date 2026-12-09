import {
  listGameReports,
  listGamesNeedingCover,
  markCoverChecked,
  saveGameCover,
} from '@sheepfold/db';
import { gameNameKey } from '@sheepfold/domain';
import type { GameMatchCandidate } from '@sheepfold/llm';
import { downloadRawgImage, searchRawgGames, type RawgGame } from '@sheepfold/sources/columns';
import type { GameDeps } from './game-deps';
import type { TaptapApp, TaptapSource } from './private';

const MAX_GAMES = 20;
const MAX_NAMES = 2;
const MAX_CANDIDATES = 5;
const REPORTS_FOR_MATCH = 5;

export interface CoverDeps extends GameDeps {
  taptap: TaptapSource | null;
  rawgApiKey?: string | undefined;
}

type CoverGame = Awaited<ReturnType<typeof listGamesNeedingCover>>[number];
type Reports = Awaited<ReturnType<typeof listGameReports>>;

const hasCjk = (text: string) => /\p{Script=Han}/u.test(text);

function namesOf(game: CoverGame): string[] {
  const seen = new Set<string>();
  return [game.nameZh, game.name, ...game.aliases].flatMap((raw) => {
    const name = raw?.replace(/[《》]/g, '').trim();
    const key = name ? gameNameKey(name) : '';
    if (!name || !key || seen.has(key)) return [];
    seen.add(key);
    return [name];
  });
}

const sameDeveloper = (a: readonly string[], b: readonly string[]) =>
  a.some((x) => b.some((y) => gameNameKey(x) === gameNameKey(y)));

async function pick(
  deps: CoverDeps,
  target: 'taptap' | 'rawg',
  game: CoverGame,
  reports: Reports,
  candidates: readonly GameMatchCandidate[],
): Promise<number | null> {
  if (!deps.llm) {
    const only = candidates.length === 1 ? candidates[0] : undefined;
    return only && sameDeveloper(only.developers, game.developers) ? 0 : null;
  }
  return deps.llm.matchGameEntry({
    target,
    name: game.name,
    nameZh: game.nameZh,
    aliases: game.aliases,
    reports: reports.map((r) => ({ title: r.title, summary: r.summary })),
    candidates,
  });
}

async function findOnTaptap(
  deps: CoverDeps,
  taptap: TaptapSource,
  game: CoverGame,
  reports: Reports,
): Promise<string | null> {
  const names = namesOf(game);
  const keys = new Set(names.map(gameNameKey));
  const found = new Map<number, TaptapApp>();
  for (const name of names.slice(0, MAX_NAMES)) {
    for (const app of await taptap.searchApps(name, deps.ctx)) {
      if (keys.has(gameNameKey(app.title)) && (app.bannerUrl || app.iconUrl))
        found.set(app.id, app);
    }
  }
  const candidates = [...found.values()].slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) return null;
  const index = await pick(
    deps,
    'taptap',
    game,
    reports,
    candidates.map((app) => ({
      name: app.title,
      developers: app.developers,
      publishers: [],
      release: null,
      description: null,
    })),
  );
  const app = index === null ? undefined : candidates[index];
  return app ? (app.bannerUrl ?? app.iconUrl) : null;
}

async function findOnRawg(
  deps: CoverDeps,
  game: CoverGame,
  reports: Reports,
  apiKey: string,
): Promise<RawgGame | null> {
  const names = namesOf(game);
  const keys = new Set(names.map(gameNameKey));
  const ordered = [...names.filter((n) => !hasCjk(n)), ...names.filter(hasCjk)];
  const found = new Map<number, RawgGame>();
  for (const name of ordered.slice(0, MAX_NAMES)) {
    for (const entry of await searchRawgGames(name, apiKey, deps.ctx)) {
      if (keys.has(gameNameKey(entry.name)) && entry.imageUrl) found.set(entry.id, entry);
    }
  }
  const candidates = [...found.values()].slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) return null;
  const index = await pick(
    deps,
    'rawg',
    game,
    reports,
    candidates.map((entry) => ({
      name: entry.name,
      developers: [],
      publishers: [],
      release: entry.released,
      description: entry.platforms.length ? `平台：${entry.platforms.join('、')}` : null,
    })),
  );
  return index === null ? null : (candidates[index] ?? null);
}

export async function findCovers(
  deps: CoverDeps,
  now: Date,
): Promise<{ checked: number; found: number }> {
  const games = await listGamesNeedingCover(deps.db, now, MAX_GAMES);
  let found = 0;
  for (const game of games) {
    try {
      const reports = await listGameReports(deps.db, game.id, REPORTS_FOR_MATCH);
      const taptap = deps.taptap
        ? await findOnTaptap(deps, deps.taptap, game, reports).catch((error: unknown) => {
            deps.logger.warn({ gameId: game.id, err: error }, '在 TapTap 上找封面图失败');
            return null;
          })
        : null;
      if (taptap) {
        await saveGameCover(deps.db, game.id, { source: 'taptap', imageUrl: taptap }, now);
        found += 1;
        continue;
      }
      const rawg = deps.rawgApiKey ? await findOnRawg(deps, game, reports, deps.rawgApiKey) : null;
      if (rawg?.imageUrl) {
        const file = await downloadRawgImage(rawg.imageUrl, deps.ctx);
        await saveGameCover(
          deps.db,
          game.id,
          { source: 'rawg', imageUrl: rawg.imageUrl, file },
          now,
        );
        found += 1;
        continue;
      }
      await markCoverChecked(deps.db, game.id, now);
    } catch (error) {
      deps.logger.warn({ gameId: game.id, err: error }, '找封面图失败');
    }
  }
  if (games.length > 0) deps.logger.info({ checked: games.length, found }, '封面图已更新');
  return { checked: games.length, found };
}

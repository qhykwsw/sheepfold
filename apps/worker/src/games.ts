import {
  countGamesNamedLike,
  gameObservations,
  listActiveGames,
  listGameReports,
  listGamesForBilibili,
  listGamesForFollowers,
  listGamesNeedingBlurb,
  listGamesNeedingSteamInfo,
  listGamesToJudge,
  listGamesToSample,
  listGamesToSearchOnSteam,
  markSteamChecked,
  saveFollowers,
  saveGameBlurb,
  saveGameEvaluation,
  saveGameSamples,
  touchSteamApps,
  type Database,
} from '@sheepfold/db';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  bilibiliAmbiguityKey,
  bilibiliKeyword,
  evaluateGame,
  GAME_KIND_LABELS,
  GAME_WINDOW_DAYS,
  GAME_STATUS_LABELS,
  gameSignalText,
  textMentions,
  type GameStatus,
} from '@sheepfold/domain';
import { SourceFetchError } from '@sheepfold/sources';
import {
  fetchCurrentPlayers,
  fetchFollowers,
  fetchSteamCandidates,
  searchBilibiliVideos,
} from '@sheepfold/sources/columns';
import type { GameDeps } from './game-deps';
import { classifyGame, reconcileGameKind } from './game-kinds';
import { checkGameMentions } from './game-mentions';
import { findCovers, type CoverDeps } from './game-covers';
import { findSteamMatch, importSteamApp } from './game-steam';

export interface GameJobDeps extends CoverDeps {
  bilibiliPauseMs?: number;
}

const MAX_NEW_APPS = 150;
const MAX_BILIBILI_GAMES = 250;
// 连续失败多半是触发了 B 站的风控，第二天再来
const MAX_BILIBILI_FAILURES = 3;

const FOLLOWERS_BATCH_MS = 50 * 60_000;

const MAX_STEAM_INFO = 100;
const REPORTS_FOR_BLURB = 6;

export async function refreshGames(deps: GameJobDeps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  let candidates: number[] = [];
  try {
    candidates = await fetchSteamCandidates(deps.ctx);
  } catch (error) {
    deps.logger.warn({ err: error }, 'Steam 榜单获取失败');
  }
  const unknown = await touchSteamApps(deps.db, candidates, now);
  let added = 0;
  for (const appId of unknown.slice(0, MAX_NEW_APPS)) {
    if (await importSteamApp(deps, appId, now, { seenOnSteam: true })) added += 1;
  }
  for (const game of await listGamesNeedingSteamInfo(deps.db, now, MAX_STEAM_INFO)) {
    await importSteamApp(deps, game.steamAppId, now, { gameId: game.id });
  }
  for (const game of await listGamesToJudge(deps.db, now, MAX_NEW_APPS)) {
    await classifyGame(deps, game.id);
  }
  const checked = await checkGameMentions(deps, now);

  const first = await evaluateActive(deps.db, now);
  const qualifying = first.filter((g) => g.evaluation.listed);
  const toSearch = await listGamesToSearchOnSteam(
    deps.db,
    qualifying.filter((g) => g.steamAppId === null).map((g) => g.id),
    now,
  );
  for (const game of toSearch) {
    try {
      const match = await findSteamMatch(deps, game);
      if (!match) {
        await markSteamChecked(deps.db, game.id, now);
        continue;
      }
      await importSteamApp(deps, match.appId, now, {
        gameId: game.id,
        app: match.app,
        reclassify: true,
      });
    } catch (error) {
      deps.logger.warn({ gameId: game.id, err: error }, '按名字找商店页失败');
    }
  }
  for (const game of qualifying) {
    if (game.kind === null) await classifyGame(deps, game.id);
    else await reconcileGameKind(deps, game.id);
  }

  const final = await evaluateActive(deps.db, now);
  for (const game of final) {
    await saveGameEvaluation(
      deps.db,
      game.id,
      { ...game.evaluation, listed: game.evaluation.listed && game.kind !== null },
      now,
    );
  }
  await writeBlurbs(deps, now);
  await findCovers(deps, now);
  const listed = final.filter((g) => g.evaluation.listed && g.kind !== null);
  deps.logger.info(
    {
      candidates: candidates.length,
      added,
      checkedMentions: checked,
      evaluated: final.length,
      indie: listed.filter((g) => g.kind === 'indie').length,
      major: listed.filter((g) => g.kind === 'major').length,
    },
    '独立游戏和大厂游戏专栏已更新',
  );
}

export async function evaluateActive(db: Database, now: Date) {
  const active = await listActiveGames(db, now);
  const observations = await gameObservations(
    db,
    active.map((g) => g.id),
    now,
  );
  return active.map((game) => ({
    ...game,
    evaluation: evaluateGame(observations.get(game.id)!, now, {
      countPlayers: !game.isIdle,
      kind: game.kind === 'major' ? 'major' : 'indie',
    }),
  }));
}

export async function writeBlurbs(deps: GameDeps, now: Date) {
  if (!deps.llm) return;
  for (const game of await listGamesNeedingBlurb(deps.db, now)) {
    try {
      const reports = await listGameReports(deps.db, game.id, REPORTS_FOR_BLURB);
      const blurb = await deps.llm.writeGameBlurb({
        column: GAME_KIND_LABELS[game.kind ?? 'indie'],
        name: game.name,
        nameZh: game.nameZh,
        description: game.description,
        status: GAME_STATUS_LABELS[game.status as GameStatus],
        signals: game.signals
          .filter((s) => s.qualified)
          .map((s) => gameSignalText(s.signal, s.value)),
        reports: reports.map((r) => ({ title: r.title, summary: r.summary })),
      });
      await saveGameBlurb(deps.db, game.id, blurb, now);
    } catch (error) {
      deps.logger.warn({ gameId: game.id, err: error }, '上榜原因撰写失败');
    }
  }
}

export async function samplePlayers(deps: GameJobDeps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const targets = await listGamesToSample(deps.db, now);
  const rows: { gameId: number; value: number }[] = [];
  const sample = async (game: (typeof targets)[number]) => {
    const counts = await Promise.all(
      [game.steamAppId, ...game.demoAppIds].map((appId) => fetchCurrentPlayers(appId, deps.ctx)),
    );
    const known = counts.filter((c): c is number => c !== null);
    if (known.length > 0) rows.push({ gameId: game.id, value: known.reduce((a, b) => a + b, 0) });
  };
  let pending = targets;
  const errors = new Map<string, number>();
  for (const attempt of [1, 2]) {
    const failed: typeof targets = [];
    for (const game of pending) {
      try {
        await sample(game);
      } catch (error) {
        failed.push(game);
        if (attempt === 2) {
          const message = error instanceof Error ? error.message : String(error);
          errors.set(message, (errors.get(message) ?? 0) + 1);
        }
      }
    }
    pending = failed;
    if (pending.length === 0) break;
  }
  await saveGameSamples(deps.db, 'players', now, rows);
  deps.logger.info(
    {
      metric: 'players',
      targets: targets.length,
      sampled: rows.length,
      failed: pending.length,
      errors: Object.fromEntries(errors),
    },
    '游戏玩家数据已采样',
  );
}

export async function sampleFollowers(deps: GameJobDeps): Promise<void> {
  const clock = () => deps.now?.() ?? new Date();
  const started = clock();
  const deadline = started.getTime() + FOLLOWERS_BATCH_MS;
  const targets = await listGamesForFollowers(deps.db, started);
  const queue = targets.map((game) => ({ game, retry: false }));
  const errors = new Map<string, number>();
  let sampled = 0;
  let left = 0;
  for (const [index, { game, retry }] of queue.entries()) {
    if (clock().getTime() >= deadline) {
      left = queue.length - index;
      break;
    }
    let value: number | null = null;
    let reason = '页面里没有关注数';
    let limited = false;
    try {
      value = await fetchFollowers(game.steamAppId, deps.ctx);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
      limited = error instanceof SourceFetchError && error.status === 429;
    }
    if (value === null && !retry) {
      // 遍历会走到后加进来的，这款排到这批最后重试
      queue.push({ game, retry: true });
      continue;
    }
    // 限流的不记今天试过，下一批再试：采到六七十款时常会被限流几分钟
    if (!limited) await saveFollowers(deps.db, game.id, clock(), value);
    if (value === null) errors.set(reason, (errors.get(reason) ?? 0) + 1);
    else sampled += 1;
  }
  deps.logger.info(
    {
      targets: targets.length,
      sampled,
      failed: [...errors.values()].reduce((a, b) => a + b, 0),
      left,
      errors: Object.fromEntries(errors),
    },
    '游戏关注数已采样',
  );
}

export async function sampleBilibili(deps: GameJobDeps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const since = now.getTime() - GAME_WINDOW_DAYS * 86_400_000;
  const targets = await listGamesForBilibili(deps.db, now, MAX_BILIBILI_GAMES);
  const rows: { gameId: number; value: number }[] = [];
  let failures = 0;
  let lastError: string | undefined;
  for (const [index, game] of targets.entries()) {
    if (index > 0) await sleep(deps.bilibiliPauseMs ?? 10_000);
    const probe = bilibiliAmbiguityKey(game);
    const ambiguous = (await countGamesNamedLike(deps.db, probe, game.id)) > 0;
    const keyword = bilibiliKeyword(game, ambiguous ? new Set([probe]) : new Set());
    const names = [
      ...new Set([keyword.replace(/ 游戏$/, ''), game.name, game.nameZh, ...game.aliases]),
    ].filter((name): name is string => Boolean(name));
    try {
      const videos = await searchBilibiliVideos(keyword, deps.ctx);
      const plays = videos
        .filter((v) => v.publishedAt && v.publishedAt.getTime() >= since)
        .filter((v) => names.some((name) => textMentions(v.text, name)))
        .reduce((sum, v) => sum + v.plays, 0);
      rows.push({ gameId: game.id, value: plays });
      failures = 0;
    } catch (error) {
      failures += 1;
      lastError = error instanceof Error ? error.message : String(error);
      if (failures >= MAX_BILIBILI_FAILURES) break;
    }
  }
  await saveGameSamples(deps.db, 'bilibili', now, rows);
  deps.logger.info(
    {
      targets: targets.length,
      sampled: rows.length,
      stoppedEarly: failures >= MAX_BILIBILI_FAILURES,
      lastError,
    },
    '独立游戏 B 站播放已采样',
  );
}

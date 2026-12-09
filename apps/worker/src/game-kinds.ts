import { getGameForJudging, listGameReports, saveGameKind } from '@sheepfold/db';
import {
  decideGameKind,
  NOT_A_GAME_PREFIX,
  type GameJudgement,
  type GameKindDecision,
} from '@sheepfold/domain';
import { majorStudios, type GameDeps } from './game-deps';

const REPORTS_FOR_JUDGING = 8;

export interface KindInput {
  name: string;
  nameZh: string | null;
  steam: {
    developers: readonly string[];
    publishers: readonly string[];
    genres: readonly string[];
    description: string | null;
  } | null;
  reports: readonly { title: string; summary: string | null }[];
}

export async function planGameKind(
  deps: GameDeps,
  input: KindInput,
): Promise<GameKindDecision | undefined> {
  let judged: GameJudgement | null = null;
  if (deps.llm) {
    judged = await deps.llm.judgeGame({
      name: input.name,
      nameZh: input.nameZh,
      steam: input.steam,
      reports: input.reports,
    });
  }
  if (!input.steam && !judged) return undefined;
  return decideGameKind({ steam: input.steam, judged }, await majorStudios(deps));
}

export async function classifyGame(deps: GameDeps, gameId: number) {
  const game = await getGameForJudging(deps.db, gameId);
  if (!game) return;
  if (game.judgeReason?.startsWith(NOT_A_GAME_PREFIX)) {
    if (game.kind !== 'other') {
      await saveGameKind(deps.db, gameId, {
        kind: 'other',
        majorStudio: null,
        reason: game.judgeReason,
      });
    }
    return;
  }
  try {
    const decision = await planGameKind(deps, {
      name: game.name,
      nameZh: game.nameZh,
      steam:
        game.steamAppId !== null && game.steamCheckedAt !== null
          ? {
              developers: game.developers,
              publishers: game.publishers,
              genres: game.genres,
              description: game.description,
            }
          : null,
      reports: await listGameReports(deps.db, gameId, REPORTS_FOR_JUDGING),
    });
    if (decision) await saveGameKind(deps.db, gameId, decision);
  } catch (error) {
    deps.logger.warn({ gameId, err: error }, '游戏分类失败');
  }
}

export async function reconcileGameKind(deps: GameDeps, gameId: number) {
  const game = await getGameForJudging(deps.db, gameId);
  if (!game || (game.kind !== 'indie' && game.kind !== 'major')) return;
  if (game.steamAppId === null || game.steamCheckedAt === null) return;
  const decision = decideGameKind(
    {
      steam: { developers: game.developers, publishers: game.publishers, genres: game.genres },
      judged: null,
    },
    await majorStudios(deps),
  );
  if (game.developers.length + game.publishers.length === 0 && decision.kind !== 'other') return;
  if (decision.kind !== game.kind || decision.majorStudio !== game.majorStudio) {
    await saveGameKind(deps.db, gameId, { ...decision, idle: undefined });
  }
}

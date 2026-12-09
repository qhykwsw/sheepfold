import { listMentionItems, saveMentionChecks } from '@sheepfold/db';
import { GAME_WINDOW_DAYS, mentionVerdict, titleNamesGame } from '@sheepfold/domain';
import { LlmGatewayError, type Llm } from '@sheepfold/llm';
import { setTimeout as sleep } from 'node:timers/promises';
import type { GameDeps } from './game-deps';

const GATEWAY_RETRY_MS = [30_000, 90_000, 180_000];

export async function retryOnGateway<T>(
  work: () => Promise<T>,
  delays: readonly number[] = GATEWAY_RETRY_MS,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const wait = delays[attempt];
      if (!(error instanceof LlmGatewayError) || wait === undefined) throw error;
      await sleep(wait);
    }
  }
}

const MAX_ITEMS_PER_RUN = 400;

export interface MentionCheckItem {
  itemId: number;
  title: string;
  titleZh: string | null;
  summaryZh: string | null;
  sourceType: string;
  games: readonly {
    gameId: number;
    name: string;
    nameZh: string | null;
    aliases: readonly string[];
    main: boolean | null;
  }[];
}

export type MentionPath = 'title' | 'confirmed' | 'rejected' | 'not_main' | 'not_media';

export interface MentionDecision {
  gameId: number;
  itemId: number;
  counted: boolean;
  path: MentionPath;
  titleNamed: boolean;
  titleNamedGames: number;
  main: boolean | null;
}

export async function decideItemMentions(
  item: MentionCheckItem,
  llm: Pick<Llm, 'pickMainGames'> | undefined,
): Promise<MentionDecision[]> {
  const named = item.games.map((game) => {
    const others = item.games.filter((g) => g.gameId !== game.gameId);
    return [item.title, item.titleZh].some((title) => title && titleNamesGame(title, game, others));
  });
  const titleNamedGames = named.filter(Boolean).length;
  const decide = (gameId: number, counted: boolean, path: MentionPath): MentionDecision => {
    const index = item.games.findIndex((g) => g.gameId === gameId);
    return {
      gameId,
      itemId: item.itemId,
      counted,
      path,
      titleNamed: named[index] ?? false,
      titleNamedGames,
      main: item.games[index]?.main ?? null,
    };
  };
  if (item.sourceType !== 'media') {
    return item.games.map((g) => decide(g.gameId, false, 'not_media'));
  }
  const verdicts = item.games.map((game, index) =>
    mentionVerdict({
      titleNamed: named[index]!,
      titleNamedGames,
      linkedGames: item.games.length,
      main: game.main,
    }),
  );
  let picked: Set<number> | undefined;
  if (llm && verdicts.includes('confirm')) {
    picked = new Set(
      await llm.pickMainGames(item.itemId, {
        title: item.titleZh ?? item.title,
        summary: item.summaryZh,
        games: item.games.map((g) => ({
          name: g.name,
          nameZh: g.nameZh ?? g.aliases.find((a) => /\p{Script=Han}/u.test(a)) ?? null,
        })),
      }),
    );
  }
  return item.games.flatMap((game, index) => {
    const verdict = verdicts[index]!;
    if (verdict === 'counted') return [decide(game.gameId, true, 'title')];
    if (verdict === 'not_counted') return [decide(game.gameId, false, 'not_main')];
    if (!picked) return [];
    return picked.has(index)
      ? [decide(game.gameId, true, 'confirmed')]
      : [decide(game.gameId, false, 'rejected')];
  });
}

export async function checkGameMentions(deps: GameDeps, now: Date): Promise<number> {
  const pending = await listMentionItems(deps.db, {
    since: new Date(now.getTime() - GAME_WINDOW_DAYS * 86_400_000),
    limit: MAX_ITEMS_PER_RUN,
  });
  let checked = 0;
  for (const item of pending) {
    try {
      const decisions = await decideItemMentions(item, deps.llm);
      const unchecked = new Set(item.games.filter((g) => !g.checked).map((g) => g.gameId));
      const fresh = decisions.filter((d) => unchecked.has(d.gameId));
      await saveMentionChecks(deps.db, fresh, now);
      checked += fresh.length;
    } catch (error) {
      deps.logger.warn({ itemId: item.itemId, err: error }, '媒体报道复核失败');
    }
  }
  return checked;
}

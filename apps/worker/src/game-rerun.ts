import {
  clearGameBlurbs,
  clearLastListed,
  findDuplicateGames,
  gameObservations,
  getGamesByIds,
  listColumnGames,
  listMentionItems,
  listRerunScope,
  mergeGames,
  saveGameEvaluation,
  saveGameKind,
  saveMentionChecks,
  type MentionItem,
  type RerunGame,
} from '@sheepfold/db';
import {
  evaluateGame,
  GAME_KIND_LABELS,
  GAME_RECENT_DAYS,
  GAME_WINDOW_DAYS,
  gameSignalText,
  mediaOutlet,
  NOT_A_GAME_PREFIX,
  steamTypeReason,
  type GameEvaluation,
  type GameKind,
  type GameKindDecision,
  type GameObservations,
} from '@sheepfold/domain';
import type { GameDeps } from './game-deps';
import { planGameKind } from './game-kinds';
import { decideItemMentions, retryOnGateway, type MentionDecision } from './game-mentions';
import { findSteamMatch, importSteamApp, type SteamMatch } from './game-steam';
import { evaluateActive, writeBlurbs } from './games';

const CONCURRENCY = 4;
const DAY_MS = 86_400_000;
const REPORTS_PER_GAME = 8;

async function mapConcurrent<T, R>(
  rows: readonly T[],
  limit: number,
  work: (row: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(rows.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, rows.length) }, async () => {
      while (next < rows.length) {
        const index = next++;
        results[index] = await work(rows[index]!);
      }
    }),
  );
  return results;
}

interface PlannedGame {
  id: number;
  row: RerunGame;
  merged: RerunGame[];
  steam: SteamMatch | null;
  kind: GameKindDecision | undefined;
  reports: { title: string; summary: string | null; at: Date; outlet: string }[];
  evaluation: GameEvaluation | null;
}

export interface RerunPlan {
  now: Date;
  only: readonly number[] | null;
  scope: RerunGame[];
  merges: { keep: RerunGame; drop: RerunGame; reason: string }[];
  games: PlannedGame[];
  decisions: MentionDecision[];
  failedItems: number;
}

const label = (game: { id: number; name: string; nameZh: string | null }) =>
  `#${game.id}「${game.nameZh ?? game.name}」`;

const mediaBefore = (row: RerunGame) => row.signals.find((s) => s.signal === 'media')?.value ?? 0;

export async function planGameRerun(
  deps: GameDeps,
  only: readonly number[] | null = null,
): Promise<RerunPlan> {
  const now = deps.now?.() ?? new Date();
  const scope = only ? await getGamesByIds(deps.db, only) : await listRerunScope(deps.db, now);
  const merges = await findDuplicateGames(deps.db, scope);
  const into = new Map<number, number>();
  for (const { keep, drop } of merges) into.set(drop.id, keep.id);
  const resolve = (id: number): number => {
    let current = id;
    for (let hops = 0; into.has(current) && hops < 10; hops += 1) current = into.get(current)!;
    return current;
  };
  const targetIds = [...new Set(scope.map((g) => resolve(g.id)))];
  const rows = new Map((await getGamesByIds(deps.db, targetIds)).map((row) => [row.id, row]));
  const dropped = merges.map((m) => m.drop);

  const allIds = [...targetIds, ...dropped.map((d) => d.id)];
  const items = await listMentionItems(deps.db, {
    gameIds: allIds,
    recheck: true,
    since: new Date(now.getTime() - GAME_RECENT_DAYS * DAY_MS),
    limit: 20_000,
  });
  let failedItems = 0;
  const decided = await mapConcurrent(items, CONCURRENCY, async (item) => {
    try {
      const decisions = await retryOnGateway(() =>
        decideItemMentions(mergedItem(item, resolve), deps.llm),
      );
      return { item, decisions };
    } catch (error) {
      failedItems += 1;
      deps.logger.warn({ itemId: item.itemId, err: error }, '重跑时复核主角失败');
      return { item, decisions: [] };
    }
  });
  const decisions = decided.flatMap((d) => d.decisions);

  const games: PlannedGame[] = await mapConcurrent(targetIds, CONCURRENCY, async (id) => {
    const row = rows.get(id)!;
    const merged = dropped.filter((d) => resolve(d.id) === id);
    const reports = decided
      .flatMap(({ item, decisions: ds }) =>
        ds.some((d) => d.gameId === id && d.counted)
          ? [
              {
                title: item.titleZh ?? item.title,
                summary: item.summaryZh,
                at: item.at,
                outlet: mediaOutlet(item.sourceName),
              },
            ]
          : [],
      )
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    const names = mergedNames(row, merged);
    let steam: SteamMatch | null = null;
    if (row.steamAppId === null) {
      try {
        steam = await findSteamMatch(deps, { ...names, id, createdAt: row.createdAt }, { reports });
      } catch (error) {
        deps.logger.warn({ gameId: id, err: error }, '重跑时找商店页失败');
      }
    }
    let kind: GameKindDecision | undefined;
    if (row.judgeReason?.startsWith(NOT_A_GAME_PREFIX)) {
      kind = { kind: 'other', majorStudio: null, reason: row.judgeReason };
    } else {
      try {
        const info =
          steam?.app ?? (row.steamCheckedAt !== null && row.steamAppId !== null ? row : null);
        kind =
          steam && steam.app.type !== 'game'
            ? { kind: 'other', majorStudio: null, reason: steamTypeReason(steam.app.type) }
            : await planGameKind(deps, {
                name: info?.name ?? row.name,
                nameZh: info?.nameZh ?? row.nameZh,
                steam: info
                  ? {
                      developers: info.developers,
                      publishers: info.publishers,
                      genres: info.genres,
                      description: info.description,
                    }
                  : null,
                reports: reports.slice(0, REPORTS_PER_GAME),
              });
      } catch (error) {
        deps.logger.warn({ gameId: id, err: error }, '重跑时分类失败');
      }
    }
    return { id, row, merged, steam, kind, reports, evaluation: null };
  });

  const observations = await gameObservations(deps.db, allIds, now);
  const windowStart = now.getTime() - GAME_WINDOW_DAYS * DAY_MS;
  for (const game of games) {
    const kind = game.kind?.kind ?? game.row.kind;
    if (kind !== 'indie' && kind !== 'major') continue;
    const parts = [game.id, ...game.merged.map((m) => m.id)].map((id) => observations.get(id)!);
    const combined: GameObservations = {
      players: parts.flatMap((p) => p.players),
      followers: parts.flatMap((p) => p.followers),
      bilibili: parts.flatMap((p) => p.bilibili),
      media: game.reports
        .filter((r) => r.at.getTime() >= windowStart)
        .map((r) => ({ outlet: r.outlet, at: r.at })),
    };
    game.evaluation = evaluateGame(combined, now, {
      countPlayers: !(game.kind?.idle ?? game.row.isIdle),
      kind,
    });
  }
  return { now, only, scope, merges, games, decisions, failedItems };
}

function mergedNames(row: RerunGame, merged: readonly RerunGame[]) {
  const aliases = [
    ...new Set([
      ...row.aliases,
      ...merged.flatMap((m) => [m.name, m.nameZh, ...m.aliases]).filter((n): n is string => !!n),
    ]),
  ];
  return { name: row.name, nameZh: row.nameZh, aliases };
}

function mergedItem(item: MentionItem, resolve: (id: number) => number) {
  const games = new Map<number, MentionItem['games'][number]>();
  for (const game of item.games) {
    const id = resolve(game.gameId);
    const seen = games.get(id);
    games.set(id, {
      ...game,
      gameId: id,
      main: seen
        ? seen.main === true || game.main === true
          ? true
          : (seen.main ?? game.main)
        : game.main,
    });
  }
  return { ...item, games: [...games.values()] };
}

export async function applyGameRerun(deps: GameDeps, plan: RerunPlan): Promise<void> {
  const now = plan.now;
  const into = new Map(plan.merges.map((m) => [m.drop.id, m.keep.id]));
  const resolve = (id: number) => {
    let current = id;
    for (let hops = 0; into.has(current) && hops < 10; hops += 1) current = into.get(current)!;
    return current;
  };
  for (const { keep, drop } of plan.merges) await mergeGames(deps.db, drop.id, resolve(keep.id));
  await saveMentionChecks(
    deps.db,
    plan.decisions.map((d) => ({ ...d, gameId: resolve(d.gameId) })),
    now,
  );
  for (const game of plan.games) {
    let id: number | undefined = game.id;
    if (game.steam) {
      id = await importSteamApp(deps, game.steam.appId, now, {
        gameId: game.id,
        app: game.steam.app,
      });
    }
    if (id !== undefined && game.kind) await saveGameKind(deps.db, id, game.kind);
  }
  const evaluated = await evaluateActive(deps.db, now);
  for (const game of evaluated) {
    await saveGameEvaluation(
      deps.db,
      game.id,
      { ...game.evaluation, listed: game.evaluation.listed && game.kind !== null },
      now,
    );
  }
  // 标准改严时，不让重跑前在榜、按新规则不达标的整批挪进"近期上过榜"
  await clearLastListed(
    deps.db,
    plan.scope.filter((g) => g.listed).map((g) => resolve(g.id)),
  );
  await clearGameBlurbs(
    deps.db,
    evaluated.filter((g) => g.evaluation.listed).map((g) => g.id),
  );
  await writeBlurbs(deps, now);
}

export async function formatRerun(
  deps: GameDeps,
  plan: RerunPlan,
  applied: boolean,
): Promise<string> {
  const lines: string[] = [];
  const listedBefore = plan.scope.filter((g) => g.listed);
  lines.push(
    plan.only
      ? `范围：指定的 ${plan.scope.length} 款，其中在榜 ${listedBefore.length} 款`
      : `范围：在榜 ${listedBefore.length} 款，近 ${GAME_RECENT_DAYS} 天上过榜 ${plan.scope.length - listedBefore.length} 款`,
  );

  lines.push('', `合并同一款游戏的两行（${plan.merges.length} 对）：`);
  for (const m of plan.merges)
    lines.push(`  ${label(m.drop)} 并入 ${label(m.keep)}（${m.reason}）`);

  const found = plan.games.filter((g) => g.steam);
  const VIA = {
    link: '条目里的链接',
    catalog: 'Steam 游戏库按名字',
    search: '商店搜索按名字',
    partial: 'Steam 游戏库里名字包含它的',
  };
  lines.push('', `补上商店页（${found.length} 款）：`);
  for (const g of found) {
    lines.push(
      `  ${label(g.row)} → ${g.steam!.app.nameZh ?? g.steam!.app.name}（appid ${g.steam!.appId}，${VIA[g.steam!.via]}）`,
    );
  }

  const counted = plan.decisions.filter((d) => d.counted);
  const byPath = (path: MentionDecision['path']) =>
    plan.decisions.filter((d) => d.path === path).length;
  lines.push(
    '',
    `重新计媒体数：核了 ${plan.decisions.length} 个关联，计数的 ${counted.length} 个（标题点名 ${byPath('title')}，复核是主角 ${byPath('confirmed')}），不计的 ${plan.decisions.length - counted.length} 个（复核不是主角 ${byPath('rejected')}，分析时标了顺带提到 ${byPath('not_main')}，不是媒体 ${byPath('not_media')}）${plan.failedItems ? `；${plan.failedItems} 条条目复核失败，没算进去` : ''}`,
  );

  const kindOf = (g: PlannedGame): GameKind | null => g.kind?.kind ?? g.row.kind;
  const changed = plan.games.filter((g) => g.kind && g.kind.kind !== g.row.kind);
  lines.push('', `分类变化（${changed.length} 款）：`);
  for (const g of changed) {
    lines.push(
      `  ${label(g.row)} ${g.row.kind ? GAME_KIND_LABELS[g.row.kind] : '未分类'} → ${GAME_KIND_LABELS[g.kind!.kind]}：${g.kind!.reason}`,
    );
  }

  const mediaAfter = (g: PlannedGame) =>
    g.evaluation?.signals.find((s) => s.signal === 'media')?.value ?? 0;
  const mediaChanged = plan.games.filter(
    (g) => g.evaluation && mediaAfter(g) !== mediaBefore(g.row),
  );
  lines.push('', `最近 ${GAME_WINDOW_DAYS} 天媒体数变化（${mediaChanged.length} 款）：`);
  for (const g of mediaChanged) {
    lines.push(`  ${label(g.row)} ${mediaBefore(g.row)} → ${mediaAfter(g)} 家`);
  }

  const wasIndie = (row: RerunGame) => row.listed && row.kind === 'indie';
  const nowIndie = (g: PlannedGame) => kindOf(g) === 'indie' && g.evaluation?.listed === true;
  const listedAfter = new Set<number>();
  if (applied) {
    for (const g of (await listColumnGames(deps.db, 'indie', plan.now)).current)
      listedAfter.add(g.id);
  }
  const stillIndie = (g: PlannedGame) => (applied ? listedAfter.has(g.id) : nowIndie(g));
  const removed = plan.scope.filter(wasIndie).flatMap((row) => {
    const merge = plan.merges.find((m) => m.drop.id === row.id);
    if (merge) return [`  ${label(row)}：并入 ${label(merge.keep)}`];
    const game = plan.games.find((g) => g.id === row.id);
    if (!game || stillIndie(game)) return [];
    const kind = kindOf(game);
    if (kind !== 'indie') {
      return [
        `  ${label(row)}：分到${kind ? GAME_KIND_LABELS[kind] : '未分类'}（${game.kind?.reason ?? row.judgeReason ?? ''}）`,
      ];
    }
    const hot = game.evaluation?.signals.filter((s) => s.qualified) ?? [];
    return [
      `  ${label(row)}：不再达标（媒体 ${mediaBefore(row)} → ${mediaAfter(game)} 家${hot.length ? `，仍达标的：${hot.map((s) => gameSignalText(s.signal, s.value)).join('、')}` : ''}）`,
    ];
  });
  lines.push('', `从独立游戏榜上拿掉（${removed.length} 款）：`, ...removed);

  const majors = plan.games.filter((g) => kindOf(g) === 'major' && g.evaluation?.listed);
  lines.push('', `上大厂游戏榜（${majors.length} 款）：`);
  for (const g of majors) {
    lines.push(
      `  ${label(g.row)}：${g.kind?.reason ?? g.row.judgeReason ?? ''}；${g
        .evaluation!.signals.filter((s) => s.qualified)
        .map((s) => gameSignalText(s.signal, s.value))
        .join('、')}`,
    );
  }
  lines.push(
    '',
    applied
      ? '已写入，在榜游戏的上榜原因已重写。'
      : '以上是计划，没有写库；确认后加 --apply 执行（模型的判断每次可能略有出入）。',
  );
  return lines.join('\n');
}

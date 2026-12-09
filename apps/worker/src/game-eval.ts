import {
  findGame,
  getItemForProcessing,
  listDomains,
  listEntityMatchers,
  listKnownGames,
  type Database,
} from '@sheepfold/db';
import {
  COLUMN_DOMAINS,
  matchKnownGames,
  mentionedEntities,
  resolveItemDomains,
  SOURCE_TYPE_LABELS,
  steamAppIdsIn,
  xAuthorEntity,
} from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import {
  decideItemMentions,
  retryOnGateway,
  type MentionCheckItem,
  type MentionPath,
} from './game-mentions';

const MENTION_EVAL_TARGET = 0.95;

export interface MentionLabel {
  item_id: number;
  game_id: number;
  label: 'main' | 'mentioned';
  game?: string;
  title?: string;
  source?: string;
}

export const GAME_MENTION_LABELS_FILE = new URL(
  '../eval/game-mention-labels.jsonl',
  import.meta.url,
);

export function parseMentionLabels(text: string): MentionLabel[] {
  return text.split('\n').flatMap((line, index) => {
    if (!line.trim()) return [];
    const row = JSON.parse(line) as Partial<MentionLabel>;
    if (
      !Number.isInteger(row.item_id) ||
      !Number.isInteger(row.game_id) ||
      (row.label !== 'main' && row.label !== 'mentioned')
    ) {
      throw new Error(
        `标注第 ${index + 1} 行格式不对：要有 item_id、game_id 和 label（main 或 mentioned）`,
      );
    }
    return [row as MentionLabel];
  });
}

export interface MentionEvalDeps {
  db: Database;
  llm: Pick<Llm, 'analyzeItem' | 'pickMainGames'>;
  concurrency?: number;
  progress?: (line: string) => void;
}

export interface Prediction {
  label: MentionLabel;
  counted: boolean;
  path: MentionPath | 'not_linked';
  titleNamed?: boolean;
  titleNamedGames?: number;
  main?: boolean | null;
}

async function reanalyze(
  deps: MentionEvalDeps,
  itemId: number,
  context: Awaited<ReturnType<typeof loadContext>>,
): Promise<MentionCheckItem | null> {
  const row = await getItemForProcessing(deps.db, itemId);
  if (!row) return null;
  const { item, source } = row;
  const general = source.domains.length === 0;
  const author = general ? xAuthorEntity(item.url, item.title, context.matchers) : undefined;
  const mentioned = mentionedEntities(item.title, context.matchers).filter((m) => m !== author);
  const ownDomains = author ? [author.domain] : source.domains;
  const analysis = await deps.llm.analyzeItem({
    itemId,
    sourceName: source.name,
    sourceType: SOURCE_TYPE_LABELS[source.type],
    publishedAt: item.publishedAt,
    title: item.title,
    text: item.body ?? '',
    domains:
      ownDomains.length > 0
        ? context.domains.filter((d) => ownDomains.includes(d.slug))
        : context.domains,
    author: author?.name,
    mentioned: mentioned.map((m) => m.name),
    knownGames: matchKnownGames(
      context.known,
      `${item.title}\n${(item.body ?? '').slice(0, 8_000)}`,
    ),
  });
  const resolved = resolveItemDomains(ownDomains, analysis.domains);
  const domains =
    general && !author ? [...new Set([...resolved, ...mentioned.map((m) => m.domain)])] : resolved;
  const games: MentionCheckItem['games'][number][] = [];
  if (domains.includes(COLUMN_DOMAINS.indie)) {
    const appIds = steamAppIdsIn([item.url, item.body, item.content].filter(Boolean).join('\n'));
    for (const [index, mention] of analysis.games.entries()) {
      const steamAppId =
        mention.steamAppId && appIds.has(mention.steamAppId) ? mention.steamAppId : null;
      const found = await findGame(deps.db, { ...mention, steamAppId });
      const gameId = found?.id ?? -(index + 1);
      const seen = games.findIndex((g) => g.gameId === gameId);
      const entry = {
        gameId,
        name: found?.name ?? mention.name,
        nameZh: found?.nameZh ?? mention.nameZh,
        aliases: found?.aliases ?? [],
        main: mention.main,
      };
      if (seen < 0) games.push(entry);
      else if (mention.main) games[seen] = { ...games[seen]!, main: true };
    }
  }
  return {
    itemId,
    title: item.title,
    titleZh: analysis.titleZh,
    summaryZh: analysis.summaryZh,
    sourceType: source.type,
    games,
  };
}

async function loadContext(db: Database) {
  const [domains, matchers, known] = await Promise.all([
    listDomains(db),
    listEntityMatchers(db),
    listKnownGames(db),
  ]);
  return { domains, matchers, known };
}

export async function evalMentionLabels(
  deps: MentionEvalDeps,
  labels: readonly MentionLabel[],
  options: { onPredictions?: (rows: readonly Prediction[]) => void } = {},
): Promise<string> {
  const context = await loadContext(deps.db);
  const itemIds = [...new Set(labels.map((l) => l.item_id))];
  const predictions: Prediction[] = [];
  const failures: string[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < itemIds.length) {
      const itemId = itemIds[next++]!;
      try {
        const result = await retryOnGateway(async () => {
          const item = await reanalyze(deps, itemId, context);
          if (!item) throw new Error('条目不存在');
          return decideItemMentions(item, deps.llm);
        });
        for (const label of labels.filter((l) => l.item_id === itemId)) {
          const decision = result.find((d) => d.gameId === label.game_id);
          predictions.push(
            decision
              ? {
                  label,
                  counted: decision.counted,
                  path: decision.path,
                  titleNamed: decision.titleNamed,
                  titleNamedGames: decision.titleNamedGames,
                  main: decision.main,
                }
              : { label, counted: false, path: 'not_linked' },
          );
        }
      } catch (error) {
        failures.push(`#${itemId}：${error instanceof Error ? error.message : String(error)}`);
      }
      done += 1;
      if (done % 50 === 0) deps.progress?.(`已处理 ${done}/${itemIds.length} 条条目`);
    }
  };
  await Promise.all(Array.from({ length: deps.concurrency ?? 4 }, worker));
  options.onPredictions?.(predictions);
  return formatEval(predictions, failures, labels.length);
}

function formatEval(
  predictions: readonly Prediction[],
  failures: readonly string[],
  total: number,
): string {
  const isMain = (p: Prediction) => p.label.label === 'main';
  const tp = predictions.filter((p) => p.counted && isMain(p)).length;
  const fp = predictions.filter((p) => p.counted && !isMain(p)).length;
  const fn = predictions.filter((p) => !p.counted && isMain(p)).length;
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  const passed = precision >= MENTION_EVAL_TARGET && recall >= MENTION_EVAL_TARGET;
  const PATHS: Record<Prediction['path'], string> = {
    title: '标题点名（只关联这一款，或标题点名的不超过三款）',
    confirmed: '复核是主角',
    rejected: '复核不是主角',
    not_main: '分析时标了顺带提到',
    not_media: '不是媒体',
    not_linked: '重新分析时没认出这款游戏',
  };
  const line = (p: Prediction) =>
    `  #${p.label.item_id} → ${p.label.game ?? `游戏 #${p.label.game_id}`}｜${p.label.source ?? ''}｜${p.label.title ?? ''}｜${PATHS[p.path]}`;
  const errors = (counted: boolean) =>
    predictions.filter((p) => p.counted === counted && isMain(p) !== counted);
  return [
    `标注 ${total} 对，评测了 ${predictions.length} 对${failures.length ? `，${failures.length} 条条目失败` : ''}`,
    `准确率 ${pct(precision)}（计数的 ${tp + fp} 对里 ${tp} 对是主角），召回率 ${pct(recall)}（主角 ${tp + fn} 对里计数了 ${tp} 对）`,
    passed
      ? `两项都达到 ${pct(MENTION_EVAL_TARGET)}，可以上线`
      : `没达到上线门槛（两项都要 ${pct(MENTION_EVAL_TARGET)}）`,
    '',
    '按定法：',
    ...Object.entries(PATHS).map(([path, text]) => {
      const rows = predictions.filter((p) => p.path === path);
      return `  ${text}：${rows.length} 对，其中主角 ${rows.filter(isMain).length} 对`;
    }),
    '',
    `误算（计数了、其实只是提到，${fp} 对）：`,
    ...errors(true).map(line),
    '',
    `漏算（是主角、没计数，${fn} 对）：`,
    ...errors(false).map(line),
    ...(failures.length ? ['', '失败的条目：', ...failures.map((f) => `  ${f}`)] : []),
  ].join('\n');
}

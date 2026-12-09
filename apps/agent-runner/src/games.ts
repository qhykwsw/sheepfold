import { getGamesByIds, recordLlmCall, type Database } from '@sheepfold/db';
import { createLlm, gatewayModels, requireGatewayKey } from '@sheepfold/llm';
import { createHostThrottle } from '@sheepfold/sources';
import { readFile, writeFile } from 'node:fs/promises';
import { pino } from 'pino';
import {
  evalMentionLabels,
  GAME_MENTION_LABELS_FILE,
  parseMentionLabels,
} from '@sheepfold/worker/game-eval';
import { applyGameRerun, formatRerun, planGameRerun } from '@sheepfold/worker/game-rerun';
import { CommandError } from './commands';

function gatewayLlm(db: Database) {
  const baseURL = process.env.LLM_BASE_URL;
  if (!baseURL) throw new CommandError('没有配置 LLM_BASE_URL，这条命令要调 LLM 网关');
  return createLlm({
    baseURL,
    apiKey: () => requireGatewayKey(),
    ...gatewayModels(),
    onCall: (call) => recordLlmCall(db, call).catch(() => undefined),
  });
}

export async function gamesEvalMentions(
  db: Database,
  options: {
    labels?: string | undefined;
    limit?: number | undefined;
    dump?: string | undefined;
  },
  progress: (line: string) => void,
): Promise<string> {
  let labels = parseMentionLabels(
    await readFile(options.labels ?? GAME_MENTION_LABELS_FILE, 'utf8'),
  );
  if (options.limit) {
    const items = new Set([...new Set(labels.map((l) => l.item_id))].slice(0, options.limit));
    labels = labels.filter((l) => items.has(l.item_id));
  }
  progress(
    `${labels.length} 对标注，${new Set(labels.map((l) => l.item_id)).size} 条条目，开始评测`,
  );
  let rows: string | undefined;
  const report = await evalMentionLabels({ db, llm: gatewayLlm(db), progress }, labels, {
    onPredictions: (predictions) => {
      rows = predictions
        .map((p) =>
          JSON.stringify({
            item_id: p.label.item_id,
            game_id: p.label.game_id,
            label: p.label.label,
            counted: p.counted,
            path: p.path,
            titleNamed: p.titleNamed ?? null,
            titleNamedGames: p.titleNamedGames ?? null,
            main: p.main ?? null,
          }),
        )
        .join('\n');
    },
  });
  if (options.dump && rows !== undefined) await writeFile(options.dump, `${rows}\n`);
  return report;
}

export async function gamesRerun(
  db: Database,
  apply: boolean,
  progress: (line: string) => void,
  only: readonly number[] | null = null,
): Promise<string> {
  const deps = {
    db,
    logger: pino({ level: 'warn' }, pino.destination(2)),
    ctx: { rsshubBaseUrl: process.env.RSSHUB_BASE_URL ?? '', throttle: createHostThrottle() },
    llm: gatewayLlm(db),
  };
  progress('计算重跑计划：核媒体报道、找商店页、分类，要问模型和请求 Steam，需要一段时间');
  if (only) {
    const found = new Set((await getGamesByIds(db, only)).map((game) => game.id));
    const missing = only.filter((id) => !found.has(id));
    if (missing.length > 0) throw new CommandError(`没有这些游戏：${missing.join('、')}`);
  }
  const plan = await planGameRerun(deps, only);
  if (apply) {
    progress('按计划写入');
    await applyGameRerun(deps, plan);
  }
  return formatRerun(deps, plan, apply);
}

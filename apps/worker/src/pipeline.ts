import {
  getItemForProcessing,
  linkGameMentions,
  listDomains,
  listEntityMatchers,
  recordStageDeferral,
  recordStageFailure,
  saveEmbedding,
  saveEnrichment,
  saveExtraction,
  type Database,
} from '@sheepfold/db';
import {
  COLUMN_DOMAINS,
  matchKnownGames,
  mentionedEntities,
  needsExtraction,
  resolveItemDomains,
  SOURCE_TYPE_LABELS,
  steamAppIdsIn,
  xAuthorEntity,
  type ActiveItemStage,
  type BodySource,
  type ItemAnalysis,
  type KnownGame,
} from '@sheepfold/domain';
import { ANALYZE_MAX_CHARS, LlmGatewayError, LlmQuotaError, type Llm } from '@sheepfold/llm';
import { htmlToMarkdown, type ArticleBody } from '@sheepfold/sources';
import type { Logger } from 'pino';

const MAX_TRANSLATE_CHARS = 20_000;
// 过了还在失败的照常计数，否则一直让网关报错的条目会永远停在处理中，拖住每日简报
const GATEWAY_GRACE_HOURS = 24;

export interface PipelineDeps {
  db: Database;
  logger: Logger;
  llm: Pick<Llm, 'analyzeItem' | 'translateMarkdown' | 'embed'>;
  extract: (url: string) => Promise<ArticleBody | null>;
  knownGames?: () => Promise<readonly KnownGame[]>;
  now?: () => Date;
}

type StageOutcome = 'done' | 'skipped' | 'retry' | 'failed' | 'deferred';

async function runStage(
  deps: PipelineDeps,
  stage: ActiveItemStage,
  itemId: number,
  work: (row: NonNullable<Awaited<ReturnType<typeof getItemForProcessing>>>) => Promise<void>,
): Promise<StageOutcome> {
  const row = await getItemForProcessing(deps.db, itemId);
  if (!row || row.item.stage !== stage) return 'skipped';
  try {
    await work(row);
    return 'done';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const now = deps.now?.() ?? new Date();
    const graceEndsAt = row.item.discoveredAt.getTime() + GATEWAY_GRACE_HOURS * 3_600_000;
    if (
      error instanceof LlmQuotaError ||
      (error instanceof LlmGatewayError && now.getTime() < graceEndsAt)
    ) {
      await recordStageDeferral(deps.db, itemId, stage, message, now);
      deps.logger.warn({ itemId, stage, err: error }, 'LLM 网关故障，条目稍后重试');
      return 'deferred';
    }
    const outcome = await recordStageFailure(deps.db, itemId, stage, message);
    deps.logger.warn({ itemId, stage, outcome, err: error }, '条目处理失败');
    return outcome;
  }
}

export function runExtract(deps: PipelineDeps, itemId: number): Promise<StageOutcome> {
  return runStage(deps, 'extract', itemId, async ({ item, source }) => {
    const feedHtml = item.content ?? item.summary ?? '';
    const feed = feedHtml ? htmlToMarkdown(feedHtml, item.url) : { markdown: '', textLength: 0 };
    let body: string | null = feed.markdown || null;
    let bodySource: BodySource = body ? 'feed' : 'none';

    if (needsExtraction(source.type, feed.textLength)) {
      try {
        const extracted = await deps.extract(item.url);
        if (extracted && extracted.textLength > feed.textLength) {
          body = extracted.markdown;
          bodySource = 'extracted';
        }
      } catch (error) {
        deps.logger.debug({ itemId, err: error }, '原网页正文提取失败');
      }
    }
    await saveExtraction(deps.db, itemId, { body, bodySource });
  });
}

export function runEnrich(deps: PipelineDeps, itemId: number): Promise<StageOutcome> {
  return runStage(deps, 'enrich', itemId, async ({ item, source }) => {
    const [allDomains, matchers] = await Promise.all([
      listDomains(deps.db),
      listEntityMatchers(deps.db),
    ]);
    const general = source.domains.length === 0;
    const author = general ? xAuthorEntity(item.url, item.title, matchers) : undefined;
    const mentioned = mentionedEntities(item.title, matchers).filter((m) => m !== author);
    const ownDomains = author ? [author.domain] : source.domains;
    const knownGames = matchKnownGames(
      (await deps.knownGames?.()) ?? [],
      `${item.title}\n${(item.body ?? '').slice(0, ANALYZE_MAX_CHARS)}`,
    );
    const judged = await deps.llm.analyzeItem({
      itemId,
      sourceName: source.name,
      sourceType: SOURCE_TYPE_LABELS[source.type],
      publishedAt: item.publishedAt,
      title: item.title,
      text: item.body ?? '',
      domains:
        ownDomains.length > 0 ? allDomains.filter((d) => ownDomains.includes(d.slug)) : allDomains,
      author: author?.name,
      mentioned: mentioned.map((m) => m.name),
      knownGames,
    });
    const resolved = resolveItemDomains(ownDomains, judged.domains);
    const analysis = {
      ...judged,
      domains:
        general && !author
          ? [...new Set([...resolved, ...mentioned.map((m) => m.domain)])]
          : resolved,
    };
    const bodyZh =
      analysis.domains.length > 0 && item.body && !analysis.language.startsWith('zh')
        ? await deps.llm.translateMarkdown(
            itemId,
            item.body.slice(0, MAX_TRANSLATE_CHARS),
            knownGames,
          )
        : null;
    await saveEnrichment(deps.db, itemId, analysis, bodyZh, deps.now?.() ?? new Date());
    if (analysis.domains.includes(COLUMN_DOMAINS.indie) && analysis.games.length > 0) {
      await linkGames(deps, itemId, analysis.games, [item.url, item.body, item.content]);
    }
  });
}

async function linkGames(
  deps: PipelineDeps,
  itemId: number,
  games: ItemAnalysis['games'],
  texts: readonly (string | null)[],
) {
  const appIds = steamAppIdsIn(texts.filter(Boolean).join('\n'));
  try {
    await linkGameMentions(
      deps.db,
      itemId,
      games.map((g) => ({
        ...g,
        steamAppId: g.steamAppId && appIds.has(g.steamAppId) ? g.steamAppId : null,
      })),
    );
  } catch (error) {
    deps.logger.warn({ itemId, err: error }, '条目关联游戏失败');
  }
}

export function runEmbed(deps: PipelineDeps, itemId: number): Promise<StageOutcome> {
  return runStage(deps, 'embed', itemId, async ({ item }) => {
    const text = [item.titleZh ?? item.title, item.summaryZh].filter(Boolean).join('\n');
    const vector = await deps.llm.embed(itemId, text);
    await saveEmbedding(deps.db, itemId, vector, deps.now?.() ?? new Date());
  });
}

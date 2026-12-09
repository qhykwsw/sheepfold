import {
  countUnsettledItems,
  findEventCandidates,
  getItemForClustering,
  getDailyBriefEdition,
  listDomains,
  listEventsFirstReportedBetween,
  listItemsToCluster,
  placeItem,
  saveDailyBrief,
  type Database,
} from '@sheepfold/db';
import {
  briefScore,
  CANDIDATE_EVENT_SIMILARITY,
  dayRange,
  isOfficialRelease,
  MIN_EVENT_IMPORTANCE,
  reportTime,
  SAME_EVENT_SIMILARITY,
} from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import type { Logger } from 'pino';

const JUDGE_CANDIDATES = 3;
const CLUSTER_BATCH = 200;
const BRIEF_CANDIDATES_PER_DOMAIN = 15;

export interface EventDeps {
  db: Database;
  logger: Logger;
  llm: Pick<Llm, 'chatModel' | 'judgeSameEvent' | 'writeBrief'>;
  officialXHandles: () => Promise<ReadonlySet<string>>;
  now?: () => Date;
}

type ClusterOutcome = 'attached' | 'created' | 'ignored' | 'skipped';

export async function clusterItem(deps: EventDeps, itemId: number): Promise<ClusterOutcome> {
  const now = deps.now?.() ?? new Date();
  const item = await getItemForClustering(deps.db, itemId);
  if (!item || item.clusteredAt) return 'skipped';

  const reportAt = reportTime(item.publishedAt, item.discoveredAt);
  const isOfficial = isOfficialRelease(
    item.sourceType,
    item.url,
    await deps.officialXHandles(),
    item.sourceEntityKind === 'organization',
  );
  const place = (target: number | 'new' | null) =>
    placeItem(deps.db, item, { target, reportAt, isOfficial }, now);

  if (!item.embedding || !item.titleZh || (item.itemDomains ?? []).length === 0) {
    await place(null);
    return 'ignored';
  }

  const candidates = await findEventCandidates(deps.db, item.embedding, reportAt, JUDGE_CANDIDATES);
  const best = candidates[0];
  let eventId: number | null = null;
  if (best && best.similarity >= SAME_EVENT_SIMILARITY) {
    eventId = best.eventId;
  } else {
    const close = candidates.filter((c) => c.similarity >= CANDIDATE_EVENT_SIMILARITY);
    if (close.length > 0) {
      const index = await deps.llm.judgeSameEvent(
        item.id,
        { title: item.titleZh, summary: item.summaryZh },
        close.map((c) => ({ title: c.titleZh, summary: c.summaryZh })),
      );
      eventId = index === null ? null : close[index]!.eventId;
    }
  }

  if (eventId !== null) {
    await place(eventId);
    return 'attached';
  }
  if ((item.importance ?? 0) >= MIN_EVENT_IMPORTANCE && item.sourceType !== 'hotlist') {
    await place('new');
    return 'created';
  }
  await place(null);
  return 'ignored';
}

export async function runClusterBatch(deps: EventDeps): Promise<Record<ClusterOutcome, number>> {
  const counts: Record<ClusterOutcome, number> = {
    attached: 0,
    created: 0,
    ignored: 0,
    skipped: 0,
  };
  for (const itemId of await listItemsToCluster(deps.db, CLUSTER_BATCH)) {
    try {
      counts[await clusterItem(deps, itemId)] += 1;
    } catch (error) {
      deps.logger.warn({ itemId, err: error }, '条目聚合失败，下一批重试');
    }
  }
  return counts;
}

const clockLabel = (date: Date) =>
  date.toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export async function generateDailyBrief(
  deps: EventDeps,
  day: string,
  options: { force?: boolean; until?: Date } = {},
): Promise<'generated' | 'exists' | 'empty'> {
  const existing = await getDailyBriefEdition(deps.db, day);
  if (existing?.final && !options.force) return 'exists';
  const { from, to } = dayRange(day);
  const final = options.until === undefined || options.until >= to;
  const until = final ? to : options.until!;
  if (final) {
    const unsettled = await countUnsettledItems(deps.db, to);
    if (unsettled > 0) throw new Error(`${day} 及之前还有 ${unsettled} 个条目没处理完，稍后重试`);
  }

  const ranked = (await listEventsFirstReportedBetween(deps.db, from, until))
    .map((event) => ({ event, score: briefScore(event.importance, event.bestTier, event.buzz) }))
    .sort((a, b) => b.score - a.score)
    .map(({ event }) => event);
  const sections = (await listDomains(deps.db)).flatMap((domain) => {
    if (domain.briefLimit === null) return [];
    const candidates = ranked
      .flatMap((event, index) => (event.domains.includes(domain.slug) ? [index] : []))
      .slice(0, BRIEF_CANDIDATES_PER_DOMAIN);
    return candidates.length > 0
      ? [{ slug: domain.slug, name: domain.name, limit: domain.briefLimit, candidates }]
      : [];
  });
  if (sections.length === 0) return 'empty';

  const indexOf = new Map(ranked.map((event, index) => [event.id, index]));
  const previous = existing
    ? {
        label: existing.final ? '全天' : `截至 ${clockLabel(existing.coversUntil)}`,
        intro: existing.intro,
        entries: existing.entries.flatMap((entry) => {
          const index = indexOf.get(entry.eventId);
          return index === undefined || !entry.domain
            ? []
            : [{ domain: entry.domain, index, comment: entry.comment }];
        }),
      }
    : undefined;

  const draft = await deps.llm.writeBrief(
    day,
    ranked.map((event) => ({
      title: event.titleZh,
      summary: event.summaryZh,
      sourceCount: event.sourceCount,
    })),
    sections,
    { scope: final ? '全天' : `截至 ${clockLabel(until)}`, previous },
  );
  await saveDailyBrief(deps.db, {
    day,
    intro: draft.intro,
    entries: draft.entries.map(({ domain, index, comment }) => ({
      eventId: ranked[index]!.id,
      comment,
      domain,
    })),
    model: deps.llm.chatModel,
    coversUntil: until,
    final,
  });
  return 'generated';
}

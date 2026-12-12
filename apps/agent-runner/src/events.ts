import {
  detachItem,
  findMergeSuspects,
  findSplitSuspects,
  getEventDetail,
  listEventsForReview,
  mergeEvents,
  recordAgentAction,
  splitEvent,
} from '@sheepfold/db';
import { CommandError, time, type CommandDeps } from './commands';

export const DEFAULT_REVIEW_HOURS = 48;

const MERGE_SUSPECT_SIMILARITY = 0.73;
const SPLIT_SUSPECT_SIMILARITY = 0.55;
const SUSPECT_LIMIT = 40;

export async function eventsReview(deps: CommandDeps, hours: number): Promise<string> {
  const since = new Date(deps.now().getTime() - hours * 3_600_000);
  const [events, merges, splits] = await Promise.all([
    listEventsForReview(deps.db, since),
    findMergeSuspects(deps.db, since, MERGE_SUSPECT_SIMILARITY, SUSPECT_LIMIT),
    findSplitSuspects(deps.db, since, SPLIT_SUSPECT_SIMILARITY, SUSPECT_LIMIT),
  ]);
  const byId = new Map(events.map((event) => [event.id, event]));
  const involved = new Set([...merges.flatMap((m) => [m.a, m.b]), ...splits.map((s) => s.eventId)]);
  const describe = (id: number) => {
    const event = byId.get(id);
    if (!event) return [`#${id}（不在时间窗内）`];
    return [
      `#${event.id} ${event.title}`,
      ...event.items.map(
        (item) => `  - i${item.id} ${item.source}（${time(item.at)}）${item.title}`,
      ),
    ];
  };
  const shown = events.filter((event) => event.items.length > 1 || involved.has(event.id));
  return [
    `最近 ${hours} 小时有新条目的事件共 ${events.length} 个；下面列出多条目事件和涉及可疑之处的事件（${shown.length} 个）：`,
    ...shown.flatMap((event) => describe(event.id)),
    '',
    `可能漏并的事件对（条目相似度 ≥ ${MERGE_SUSPECT_SIMILARITY}）：`,
    ...(merges.length > 0
      ? merges.map((m) => `  #${m.a} ↔ #${m.b} 相似度 ${m.similarity.toFixed(2)}`)
      : ['  无']),
    '',
    `可能错并的条目（与同事件其他条目的相似度都 < ${SPLIT_SUSPECT_SIMILARITY}）：`,
    ...(splits.length > 0
      ? splits.map((s) => `  #${s.eventId} 中的 i${s.itemId} 相似度 ${s.similarity.toFixed(2)}`)
      : ['  无']),
  ].join('\n');
}

export async function eventsShow(deps: CommandDeps, eventId: number): Promise<string> {
  const detail = await getEventDetail(deps.db, eventId);
  if (!detail) throw new CommandError(`事件 #${eventId} 不存在`);
  const { event, timeline } = detail;
  return [
    `#${event.id} ${event.titleZh}`,
    event.summaryZh ?? '',
    `领域 ${event.domains.join('/')}，${event.sourceCount} 个信源、${event.itemCount} 个条目，首报 ${time(event.firstReportedAt)}`,
    '',
    ...timeline.map(
      (row) =>
        `i${row.id} ${time(row.reportAt)} ${row.sourceName}${row.isOfficial ? '（官方）' : ''}\n  ${row.titleZh ?? row.title}\n  ${row.summaryZh ?? ''}`,
    ),
  ].join('\n');
}

export async function eventsMerge(
  deps: CommandDeps,
  keepId: number,
  otherId: number,
  note: string,
): Promise<string> {
  try {
    await mergeEvents(deps.db, keepId, otherId);
  } catch (error) {
    throw new CommandError((error as Error).message);
  }
  await recordAgentAction(deps.db, {
    runId: deps.runId,
    action: 'events.merge',
    subject: `#${keepId}`,
    detail: { keepId, otherId },
    note,
  });
  return `已把 #${otherId} 并入 #${keepId}`;
}

export async function eventsSplit(
  deps: CommandDeps,
  eventId: number,
  itemIds: number[],
  note: string,
): Promise<string> {
  let newId: number;
  try {
    newId = await splitEvent(deps.db, eventId, itemIds);
  } catch (error) {
    throw new CommandError((error as Error).message);
  }
  await recordAgentAction(deps.db, {
    runId: deps.runId,
    action: 'events.split',
    subject: `#${eventId}`,
    detail: { eventId, itemIds, newEventId: newId },
    note,
  });
  return `已把 ${itemIds.map((id) => `i${id}`).join('、')} 从 #${eventId} 拆出为新事件 #${newId}`;
}

export async function eventsDetach(
  deps: CommandDeps,
  itemId: number,
  note: string,
): Promise<string> {
  const eventId = await detachItem(deps.db, itemId);
  if (eventId === null) throw new CommandError(`条目 i${itemId} 不属于任何事件`);
  await recordAgentAction(deps.db, {
    runId: deps.runId,
    action: 'events.detach',
    subject: `i${itemId}`,
    detail: { itemId, eventId },
    note,
  });
  return `已把 i${itemId} 移出 #${eventId}`;
}

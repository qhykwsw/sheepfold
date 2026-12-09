import {
  assignEventTopics,
  eventTopicCandidates,
  listEventsToClassify,
  listTopicsToBackfill,
  listTopicsToEmbed,
  markEventsTopicsChecked,
  markTopicBackfilled,
  saveTopicEmbedding,
  topicBackfillCandidates,
  type Database,
} from '@sheepfold/db';
import {
  MAX_TOPICS_PER_EVENT,
  TOPIC_ASSIGN_DELAY_MINUTES,
  TOPIC_BACKFILL_DAYS,
  TOPIC_CANDIDATE_SIMILARITY,
  TOPIC_CANDIDATES,
  topicText,
} from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import type { Logger } from 'pino';

const CLASSIFY_BATCH = 60;
const BACKFILL_CANDIDATES = 120;
const BACKFILL_CHUNK = 20;

export interface TopicDeps {
  db: Database;
  logger: Logger;
  llm: Pick<Llm, 'embed' | 'classifyEventTopics' | 'filterTopicEvents'>;
  now?: () => Date;
}

export async function runTopicPipeline(deps: TopicDeps) {
  const now = deps.now?.() ?? new Date();
  const counts = { embedded: 0, backfilled: 0, classified: 0, assigned: 0 };

  for (const topic of await listTopicsToEmbed(deps.db)) {
    await saveTopicEmbedding(deps.db, topic.id, await deps.llm.embed(null, topicText(topic)), now);
    counts.embedded += 1;
  }

  const since = new Date(now.getTime() - TOPIC_BACKFILL_DAYS * 86_400_000);
  for (const topic of await listTopicsToBackfill(deps.db)) {
    const candidates = await topicBackfillCandidates(
      deps.db,
      topic.id,
      since,
      TOPIC_CANDIDATE_SIMILARITY,
      BACKFILL_CANDIDATES,
    );
    for (let start = 0; start < candidates.length; start += BACKFILL_CHUNK) {
      const chunk = candidates.slice(start, start + BACKFILL_CHUNK);
      const picked = await deps.llm.filterTopicEvents(
        topic,
        chunk.map((event) => ({ title: event.titleZh, summary: event.summaryZh })),
      );
      counts.assigned += await assignEventTopics(
        deps.db,
        picked.map((index) => ({ eventId: chunk[index]!.id, topicId: topic.id })),
        'pipeline',
      );
    }
    await markTopicBackfilled(deps.db, topic.id, now);
    counts.backfilled += 1;
  }

  const ready = new Date(now.getTime() - TOPIC_ASSIGN_DELAY_MINUTES * 60_000);
  const checked: number[] = [];
  for (const event of await listEventsToClassify(deps.db, ready, CLASSIFY_BATCH)) {
    try {
      const candidates = await eventTopicCandidates(
        deps.db,
        event.id,
        TOPIC_CANDIDATE_SIMILARITY,
        TOPIC_CANDIDATES,
      );
      if (candidates.length > 0) {
        const picked = await deps.llm.classifyEventTopics(
          { title: event.titleZh, summary: event.summaryZh },
          candidates,
          MAX_TOPICS_PER_EVENT,
        );
        counts.assigned += await assignEventTopics(
          deps.db,
          picked.map((index) => ({ eventId: event.id, topicId: candidates[index]!.id })),
          'pipeline',
        );
      }
      checked.push(event.id);
    } catch (error) {
      deps.logger.warn({ eventId: event.id, err: error }, '事件归类话题失败，下一轮重试');
    }
  }
  await markEventsTopicsChecked(deps.db, checked, now);
  counts.classified = checked.length;
  return counts;
}

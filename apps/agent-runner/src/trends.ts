import {
  getTopicSeries,
  hasTrendAnalysis,
  listActiveTopics,
  listDomains,
  type Database,
} from '@sheepfold/db';
import {
  pickTrendTopics,
  previousWeekStart,
  shiftDay,
  TREND_MIN_WEEKLY_EVENTS,
} from '@sheepfold/domain';

export async function selectTrendTopics(
  db: Database,
  today: string,
): Promise<{ topicId: number; weekStart: string }[]> {
  const weekStart = previousWeekStart(today);
  const [topics, domains] = await Promise.all([listActiveTopics(db), listDomains(db)]);
  const series = await getTopicSeries(
    db,
    topics.map((t) => t.id),
    weekStart,
    shiftDay(weekStart, 6),
  );
  const ranked = topics
    .map((topic) => {
      const days = series.get(topic.id) ?? [];
      return {
        topicId: topic.id,
        domains: topic.domains,
        buzz: days.reduce((sum, d) => sum + d.buzz, 0),
        events: days.reduce((sum, d) => sum + d.events, 0),
      };
    })
    .filter((t) => t.events >= TREND_MIN_WEEKLY_EVENTS)
    .sort((a, b) => b.buzz - a.buzz);
  const unwritten = [];
  for (const topic of ranked) {
    if (!(await hasTrendAnalysis(db, topic.topicId, weekStart))) unwritten.push(topic);
  }
  return pickTrendTopics(
    unwritten,
    domains.map((domain) => domain.slug),
  ).map((topic) => ({ topicId: topic.topicId, weekStart }));
}

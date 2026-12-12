export const TOPIC_STATUSES = ['active', 'archived', 'merged'] as const;
export type TopicStatus = (typeof TOPIC_STATUSES)[number];

export const TOPIC_ASSIGN_DELAY_MINUTES = 30;
export const TOPIC_CANDIDATE_SIMILARITY = 0.33;
export const TOPIC_CANDIDATES = 6;
export const MAX_TOPICS_PER_EVENT = 2;
export const TOPIC_BACKFILL_DAYS = 30;

export const TREND_TOPICS_PER_WEEK = 3;
export const TREND_MIN_WEEKLY_EVENTS = 3;

export function pickTrendTopics<T extends { domains: readonly string[] }>(
  ranked: readonly T[],
  domains: readonly string[],
  count: number = TREND_TOPICS_PER_WEEK,
): T[] {
  const picked = new Set<T>();
  for (const domain of domains) {
    const top = ranked.find((topic) => topic.domains.includes(domain) && !picked.has(topic));
    if (top) picked.add(top);
  }
  for (const topic of ranked) {
    if (picked.size >= count) break;
    picked.add(topic);
  }
  return ranked.filter((topic) => picked.has(topic));
}

export function topicText(topic: { name: string; description: string }): string {
  return `${topic.name}：${topic.description}`;
}

export function previousWeekStart(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - sinceMonday - 7);
  return date.toISOString().slice(0, 10);
}

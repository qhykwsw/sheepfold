import { getTopicSeries, latestTrendTitles, listActiveTopics, listDomains } from '@sheepfold/db';
import { balanceByDomain, shanghaiDay, shiftDay } from '@sheepfold/domain';
import { cache } from 'react';
import { getDb } from './server';

const DAYS = 30;
const MIN_BASE = 20;

const TRENDS_TTL_MS = 10 * 60_000;
let trendsCache: { at: number; value: ReturnType<typeof loadTopicTrends> } | undefined;

// 不用 unstable_cache：它要把结果转成 JSON，日期会变成字符串
export const topicTrends = cache(() => {
  const now = Date.now();
  if (!trendsCache || now - trendsCache.at >= TRENDS_TTL_MS) {
    const value = loadTopicTrends();
    trendsCache = { at: now, value };
    value.catch(() => {
      if (trendsCache?.value === value) trendsCache = undefined;
    });
  }
  return trendsCache.value;
});

async function loadTopicTrends() {
  const db = getDb();
  const today = shanghaiDay(new Date());
  const [topics, domains] = await Promise.all([listActiveTopics(db), listDomains(db)]);
  const ids = topics.map((topic) => topic.id);
  const [series, analyses] = await Promise.all([
    getTopicSeries(db, ids, shiftDay(today, -(DAYS - 1)), today),
    latestTrendTitles(db, ids),
  ]);
  const ranked = topics
    .map((topic) => {
      const days = series.get(topic.id) ?? [];
      return { topic, days, ...weekOverWeek(days), analysis: analyses.get(topic.id) };
    })
    .sort((a, b) => b.recent - a.recent);
  return balanceByDomain(
    ranked,
    (row) => row.topic.domains,
    domains.map((domain) => domain.slug),
  );
}

export function weekOverWeek(days: readonly { buzz: number }[]) {
  const sum = (rows: readonly { buzz: number }[]) =>
    rows.reduce((total, day) => total + day.buzz, 0);
  const recent = sum(days.slice(-7));
  const previous = sum(days.slice(-14, -7));
  const change = previous >= MIN_BASE ? Math.round(((recent - previous) / previous) * 100) : null;
  return { recent, change };
}

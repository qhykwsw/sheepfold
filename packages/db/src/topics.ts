import type { DomainSlug } from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from './client';
import { BUZZ_WEIGHT_SQL } from './events';
import { eventTopics, events, items, topics, trendAnalyses } from './schema';

export async function listTopicsToEmbed(db: Database) {
  return db
    .select({ id: topics.id, name: topics.name, description: topics.description })
    .from(topics)
    .where(and(eq(topics.status, 'active'), isNull(topics.embeddedAt)));
}

export async function saveTopicEmbedding(
  db: Database,
  topicId: number,
  embedding: number[],
  now: Date,
): Promise<void> {
  await db
    .update(topics)
    .set({ embedding, embeddedAt: now, backfilledAt: null })
    .where(eq(topics.id, topicId));
}

export async function listTopicsToBackfill(db: Database) {
  return db
    .select({ id: topics.id, name: topics.name, description: topics.description })
    .from(topics)
    .where(
      and(eq(topics.status, 'active'), isNotNull(topics.embedding), isNull(topics.backfilledAt)),
    );
}

export async function markTopicBackfilled(db: Database, topicId: number, now: Date): Promise<void> {
  await db.update(topics).set({ backfilledAt: now }).where(eq(topics.id, topicId));
}

export async function topicBackfillCandidates(
  db: Database,
  topicId: number,
  since: Date,
  minSimilarity: number,
  limit: number,
) {
  // 先聚合成子表再关联，避免相关子查询认错列
  const centroids = db
    .select({ eventId: items.eventId, centroid: sql`avg(${items.embedding})`.as('centroid') })
    .from(items)
    .innerJoin(events, eq(events.id, items.eventId))
    .where(gte(events.lastItemAt, since))
    .groupBy(items.eventId)
    .as('centroids');
  const similarity = sql<number>`1 - (${centroids.centroid} <=> (select ${topics.embedding} from ${topics} where ${topics.id} = ${topicId}))`;
  const rows = await db
    .select({
      id: events.id,
      titleZh: events.titleZh,
      summaryZh: events.summaryZh,
      similarity: similarity.mapWith(Number),
    })
    .from(events)
    .innerJoin(centroids, eq(centroids.eventId, events.id))
    .where(
      and(
        sql`not exists (select 1 from ${eventTopics} where ${eventTopics.eventId} = ${events.id} and ${eventTopics.topicId} = ${topicId})`,
        sql`${similarity} >= ${minSimilarity}`,
      ),
    )
    .orderBy(desc(similarity))
    .limit(limit);
  return rows;
}

export async function listEventsToClassify(db: Database, createdBefore: Date, limit: number) {
  return db
    .select({ id: events.id, titleZh: events.titleZh, summaryZh: events.summaryZh })
    .from(events)
    .where(and(isNull(events.topicsCheckedAt), lt(events.createdAt, createdBefore)))
    .orderBy(asc(events.createdAt))
    .limit(limit);
}

export async function eventTopicCandidates(
  db: Database,
  eventId: number,
  minSimilarity: number,
  limit: number,
) {
  const similarity = sql<number>`1 - ((select avg(${items.embedding}) from ${items} where ${items.eventId} = ${eventId}) <=> ${topics.embedding})`;
  return db
    .select({
      id: topics.id,
      name: topics.name,
      description: topics.description,
      similarity: similarity.mapWith(Number),
    })
    .from(topics)
    .where(
      and(
        eq(topics.status, 'active'),
        isNotNull(topics.embedding),
        sql`${similarity} >= ${minSimilarity}`,
      ),
    )
    .orderBy(desc(similarity))
    .limit(limit);
}

export async function assignEventTopics(
  db: Database,
  pairs: { eventId: number; topicId: number }[],
  assignedBy: 'pipeline' | 'agent',
): Promise<number> {
  if (pairs.length === 0) return 0;
  const rows = await db
    .insert(eventTopics)
    .values(pairs.map((pair) => ({ ...pair, assignedBy })))
    .onConflictDoNothing()
    .returning({ eventId: eventTopics.eventId });
  return rows.length;
}

export async function markEventsTopicsChecked(
  db: Database,
  eventIds: number[],
  now: Date,
): Promise<void> {
  if (eventIds.length === 0) return;
  await db.update(events).set({ topicsCheckedAt: now }).where(inArray(events.id, eventIds));
}

export interface TopicDay {
  day: string;
  buzz: number;
  events: number;
}

export async function getTopicSeries(
  db: Database,
  topicIds: number[],
  from: string,
  to: string,
): Promise<Map<number, TopicDay[]>> {
  const series = new Map<number, TopicDay[]>(topicIds.map((id) => [id, []]));
  if (topicIds.length === 0) return series;
  const ids = sql.raw(`array[${topicIds.map((id) => Number(id)).join(',')}]::int[]`);
  const result = await db.execute<{
    topic_id: number;
    day: string;
    buzz: number;
    events: number;
  }>(sql`
    with days as (
      select generate_series(${from}::date, ${to}::date, interval '1 day')::date as day
    ),
    contrib as (
      select et.topic_id, (i.report_at at time zone 'Asia/Shanghai')::date as day,
        i.event_id, i.source_id, max(${BUZZ_WEIGHT_SQL}) as weight
      from ${eventTopics} et
      join ${items} i on i.event_id = et.event_id
      join sources s on s.id = i.source_id
      where et.topic_id = any(${ids})
        and i.report_at >= (${from}::date)::timestamp at time zone 'Asia/Shanghai'
      group by 1, 2, 3, 4
    )
    select t.topic_id, to_char(d.day, 'YYYY-MM-DD') as day,
      coalesce(sum(c.weight), 0)::float as buzz, count(distinct c.event_id)::int as events
    from unnest(${ids}) as t(topic_id)
    cross join days d
    left join contrib c on c.topic_id = t.topic_id and c.day = d.day
    group by t.topic_id, d.day
    order by t.topic_id, d.day
  `);
  for (const row of result.rows) {
    series.get(Number(row.topic_id))?.push({
      day: row.day,
      buzz: Number(row.buzz),
      events: Number(row.events),
    });
  }
  return series;
}

const topicFields = {
  id: topics.id,
  name: topics.name,
  description: topics.description,
  domains: topics.domains,
  status: topics.status,
  mergedIntoId: topics.mergedIntoId,
  createdAt: topics.createdAt,
};

export async function listActiveTopics(db: Database) {
  const stats = db
    .select({
      topicId: eventTopics.topicId,
      eventCount: sql<number>`count(*)::int`.as('event_count'),
      lastEventAt: sql<Date | null>`max(${events.lastItemAt})`.as('last_event_at'),
    })
    .from(eventTopics)
    .innerJoin(events, eq(events.id, eventTopics.eventId))
    .groupBy(eventTopics.topicId)
    .as('stats');
  const rows = await db
    .select({
      ...topicFields,
      eventCount: sql<number>`coalesce(${stats.eventCount}, 0)`.mapWith(Number),
      lastEventAt: stats.lastEventAt,
    })
    .from(topics)
    .leftJoin(stats, eq(stats.topicId, topics.id))
    .where(eq(topics.status, 'active'))
    .orderBy(asc(topics.id));
  return rows.map((row) => ({
    ...row,
    lastEventAt: row.lastEventAt ? new Date(row.lastEventAt) : null,
  }));
}

export async function getTopic(db: Database, topicId: number) {
  let id = topicId;
  for (let hops = 0; hops < 5; hops += 1) {
    const [row] = await db.select(topicFields).from(topics).where(eq(topics.id, id));
    if (!row) return undefined;
    if (row.status !== 'merged' || !row.mergedIntoId) return row;
    id = row.mergedIntoId;
  }
  return undefined;
}

export type TopicRow = NonNullable<Awaited<ReturnType<typeof getTopic>>>;

export async function listTopicEvents(
  db: Database,
  topicId: number,
  since: Date,
  limit: number,
  until?: Date,
  order: 'recent' | 'important' = 'recent',
) {
  return db
    .select({
      id: events.id,
      titleZh: events.titleZh,
      summaryZh: events.summaryZh,
      domains: events.domains,
      importance: events.importance,
      bestTier: events.bestTier,
      itemCount: events.itemCount,
      sourceCount: events.sourceCount,
      firstReportedAt: events.firstReportedAt,
      officialAt: events.officialAt,
      lastItemAt: events.lastItemAt,
      buzz: events.buzz,
    })
    .from(eventTopics)
    .innerJoin(events, eq(events.id, eventTopics.eventId))
    .where(
      and(
        eq(eventTopics.topicId, topicId),
        gte(events.lastItemAt, since),
        until ? lt(events.firstReportedAt, until) : undefined,
      ),
    )
    .orderBy(
      ...(order === 'important' ? [desc(events.importance), desc(events.sourceCount)] : []),
      desc(events.firstReportedAt),
    )
    .limit(limit);
}

export async function listEventTopics(db: Database, eventId: number) {
  return db
    .select({ id: topics.id, name: topics.name })
    .from(eventTopics)
    .innerJoin(topics, eq(topics.id, eventTopics.topicId))
    .where(and(eq(eventTopics.eventId, eventId), eq(topics.status, 'active')));
}

export async function listUnassignedEvents(
  db: Database,
  since: Date,
  minImportance: number,
  limit: number,
) {
  return db
    .select({
      id: events.id,
      titleZh: events.titleZh,
      domains: events.domains,
      importance: events.importance,
      sourceCount: events.sourceCount,
      firstReportedAt: events.firstReportedAt,
    })
    .from(events)
    .where(
      and(
        gte(events.lastItemAt, since),
        gte(events.importance, minImportance),
        sql`not exists (select 1 from ${eventTopics} et join ${topics} t on t.id = et.topic_id where et.event_id = ${events.id} and t.status = 'active')`,
      ),
    )
    .orderBy(desc(events.importance), desc(events.firstReportedAt))
    .limit(limit);
}

export async function createTopic(
  db: Database,
  topic: { name: string; description: string; domains: DomainSlug[] },
): Promise<number> {
  const [row] = await db.insert(topics).values(topic).returning({ id: topics.id });
  return row!.id;
}

export async function updateTopic(
  db: Database,
  topicId: number,
  fields: { name?: string; description?: string; domains?: DomainSlug[] },
): Promise<void> {
  await db
    .update(topics)
    .set({ ...fields, embedding: null, embeddedAt: null, backfilledAt: null })
    .where(and(eq(topics.id, topicId), eq(topics.status, 'active')));
}

export async function mergeTopics(db: Database, keepId: number, otherId: number): Promise<void> {
  if (keepId === otherId) throw new Error('不能把话题合并到自己');
  await db.transaction(async (tx) => {
    const found = await tx
      .select({ id: topics.id })
      .from(topics)
      .where(and(inArray(topics.id, [keepId, otherId]), eq(topics.status, 'active')));
    if (found.length !== 2) throw new Error(`话题 ${keepId} 或 ${otherId} 不存在或已停用`);
    await tx.execute(sql`
      insert into ${eventTopics} (event_id, topic_id, assigned_by)
      select event_id, ${keepId}, assigned_by from ${eventTopics} where topic_id = ${otherId}
      on conflict do nothing
    `);
    await tx.delete(eventTopics).where(eq(eventTopics.topicId, otherId));
    await tx.execute(sql`
      update ${trendAnalyses} set topic_id = ${keepId}
      where topic_id = ${otherId}
        and week_start not in (select week_start from ${trendAnalyses} where topic_id = ${keepId})
    `);
    await tx
      .update(topics)
      .set({ status: 'merged', mergedIntoId: keepId, archivedAt: new Date() })
      .where(eq(topics.id, otherId));
    await tx.update(topics).set({ mergedIntoId: keepId }).where(eq(topics.mergedIntoId, otherId));
  });
}

export async function archiveTopic(db: Database, topicId: number): Promise<boolean> {
  const rows = await db
    .update(topics)
    .set({ status: 'archived', archivedAt: new Date() })
    .where(and(eq(topics.id, topicId), eq(topics.status, 'active')))
    .returning({ id: topics.id });
  return rows.length > 0;
}

export async function unassignEventTopic(
  db: Database,
  topicId: number,
  eventId: number,
): Promise<boolean> {
  const rows = await db
    .delete(eventTopics)
    .where(and(eq(eventTopics.topicId, topicId), eq(eventTopics.eventId, eventId)))
    .returning({ eventId: eventTopics.eventId });
  return rows.length > 0;
}

export async function saveTrendAnalysis(
  db: Database,
  analysis: typeof trendAnalyses.$inferInsert,
): Promise<number> {
  const [row] = await db
    .insert(trendAnalyses)
    .values(analysis)
    .onConflictDoUpdate({
      target: [trendAnalyses.topicId, trendAnalyses.weekStart],
      set: {
        title: analysis.title,
        content: analysis.content,
        agentRunId: analysis.agentRunId,
        createdAt: sql`now()`,
      },
    })
    .returning({ id: trendAnalyses.id });
  return row!.id;
}

export async function listTrendAnalyses(db: Database, topicId: number, limit: number) {
  return db
    .select({
      id: trendAnalyses.id,
      topicId: trendAnalyses.topicId,
      weekStart: trendAnalyses.weekStart,
      title: trendAnalyses.title,
      content: trendAnalyses.content,
      agentRunId: trendAnalyses.agentRunId,
      createdAt: trendAnalyses.createdAt,
    })
    .from(trendAnalyses)
    .where(eq(trendAnalyses.topicId, topicId))
    .orderBy(desc(trendAnalyses.weekStart))
    .limit(limit);
}

export async function hasTrendAnalysis(
  db: Database,
  topicId: number,
  weekStart: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: trendAnalyses.id })
    .from(trendAnalyses)
    .where(and(eq(trendAnalyses.topicId, topicId), eq(trendAnalyses.weekStart, weekStart)));
  return row !== undefined;
}

export async function latestTrendTitles(db: Database, topicIds: number[]) {
  if (topicIds.length === 0) return new Map<number, { title: string; weekStart: string }>();
  const rows = await db
    .selectDistinctOn([trendAnalyses.topicId], {
      topicId: trendAnalyses.topicId,
      title: trendAnalyses.title,
      weekStart: trendAnalyses.weekStart,
    })
    .from(trendAnalyses)
    .where(inArray(trendAnalyses.topicId, topicIds))
    .orderBy(trendAnalyses.topicId, desc(trendAnalyses.weekStart));
  return new Map(rows.map((row) => [row.topicId, { title: row.title, weekStart: row.weekStart }]));
}

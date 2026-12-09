import {
  balanceByDomain,
  BUZZ_HALF_LIFE_HOURS,
  BUZZ_WEIGHTS,
  EVENT_WINDOW_HOURS,
  HOTSPOT_MIN_SOURCES,
  HOTSPOT_WINDOW_HOURS,
  summarizeEvent,
  type DomainSlug,
} from '@sheepfold/domain';
import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from 'drizzle-orm';
import type { Database, Executor } from './client';
import { listDomains } from './domains';
import { dailyBriefs, entities, events, items, sources } from './schema';

/** 早的先处理，让事件由首报建立 */
export async function listItemsToCluster(db: Database, limit: number): Promise<number[]> {
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.stage, 'done'), isNull(items.clusteredAt)))
    .orderBy(asc(sql`coalesce(${items.publishedAt}, ${items.discoveredAt})`), asc(items.id))
    .limit(limit);
  return rows.map((row) => row.id);
}

export async function getItemForClustering(db: Database, itemId: number) {
  const [row] = await db
    .select({
      id: items.id,
      url: items.url,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      importance: items.importance,
      itemDomains: items.itemDomains,
      publishedAt: items.publishedAt,
      discoveredAt: items.discoveredAt,
      embedding: items.embedding,
      clusteredAt: items.clusteredAt,
      sourceType: sources.type,
      sourceTier: sources.tier,
      sourceEntityKind: entities.kind,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .leftJoin(entities, eq(entities.slug, sources.entitySlug))
    .where(and(eq(items.id, itemId), eq(items.stage, 'done')));
  return row;
}

export type ItemForClustering = NonNullable<Awaited<ReturnType<typeof getItemForClustering>>>;

export interface EventCandidate {
  eventId: number;
  similarity: number;
  titleZh: string;
  summaryZh: string | null;
  firstReportedAt: Date;
}

export async function findEventCandidates(
  db: Database,
  embedding: number[],
  reportAt: Date,
  limit: number,
): Promise<EventCandidate[]> {
  const windowMs = EVENT_WINDOW_HOURS * 3_600_000;
  const distance = cosineDistance(items.embedding, embedding);
  return db.transaction(async (tx) => {
    // 带过滤条件的向量检索：让 HNSW 索引继续往下找，直到凑够满足时间窗的结果
    await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);
    const nearest = tx
      .select({ eventId: items.eventId, distance: distance.as('distance') })
      .from(items)
      .where(
        and(
          isNotNull(items.eventId),
          gte(items.reportAt, new Date(reportAt.getTime() - windowMs)),
          lt(items.reportAt, new Date(reportAt.getTime() + windowMs)),
        ),
      )
      .orderBy(distance)
      .limit(limit * 8)
      .as('nearest');
    const rows = await tx
      .select({
        eventId: events.id,
        similarity: sql<number>`1 - min(${nearest.distance})`.mapWith(Number),
        titleZh: events.titleZh,
        summaryZh: events.summaryZh,
        firstReportedAt: events.firstReportedAt,
      })
      .from(nearest)
      .innerJoin(events, eq(events.id, nearest.eventId))
      .groupBy(events.id)
      .orderBy(sql`min(${nearest.distance})`)
      .limit(limit);
    return rows;
  });
}

export interface ClusterPlacement {
  target: number | 'new' | null;
  reportAt: Date;
  isOfficial: boolean;
}

export async function placeItem(
  db: Database,
  item: ItemForClustering,
  placement: ClusterPlacement,
  now: Date,
): Promise<number | null> {
  return db.transaction(async (tx) => {
    let eventId: number | null = null;
    if (placement.target === 'new') {
      const [created] = await tx
        .insert(events)
        .values({
          titleZh: item.titleZh ?? '',
          summaryZh: item.summaryZh,
          domains: item.itemDomains ?? [],
          importance: item.importance ?? 0,
          bestTier: item.sourceTier,
          firstReportItemId: item.id,
          firstReportedAt: placement.reportAt,
          itemCount: 1,
          sourceCount: 1,
          lastItemAt: placement.reportAt,
        })
        .returning({ id: events.id });
      eventId = created!.id;
    } else {
      eventId = placement.target;
    }
    await tx
      .update(items)
      .set({
        eventId,
        reportAt: placement.reportAt,
        isOfficial: placement.isOfficial,
        clusteredAt: now,
      })
      .where(eq(items.id, item.id));
    if (eventId !== null) await refreshEvent(tx, eventId);
    return eventId;
  });
}

export async function refreshEvent(db: Executor, eventId: number): Promise<void> {
  const members = await db
    .select({
      itemId: items.id,
      sourceId: items.sourceId,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      importance: items.importance,
      domains: items.itemDomains,
      tier: sources.tier,
      reportAt: items.reportAt,
      isOfficial: items.isOfficial,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(eq(items.eventId, eventId));
  if (members.length === 0) {
    await db.delete(events).where(eq(events.id, eventId));
    return;
  }
  const summary = summarizeEvent(
    members.map((m) => ({
      ...m,
      titleZh: m.titleZh ?? '',
      importance: m.importance ?? 0,
      domains: m.domains ?? [],
      reportAt: m.reportAt ?? new Date(0),
      isOfficial: m.isOfficial ?? false,
    })),
  );
  await db
    .update(events)
    .set({ ...summary, domains: summary.domains, updatedAt: new Date() })
    .where(eq(events.id, eventId));
}

export const BUZZ_WEIGHT_SQL = sql.raw(
  `case s.type ${Object.entries(BUZZ_WEIGHTS)
    .map(([type, weight]) => `when '${type}' then ${weight}`)
    .join(' ')} else 1 end`,
);

const BUZZ_LOOKBACK_HOURS = 7 * 24;

export async function refreshBuzz(db: Database, now: Date): Promise<number> {
  const at = sql`${now.toISOString()}::timestamptz`;
  return db.transaction(async (tx) => {
    // 讨论度一直在衰减，不改事件的更新时间，免得演示库同步每小时把窗口里的事件全重推一遍
    await tx.execute(sql`select set_config('sheepfold.keep_updated_at', 'on', true)`);
    const updated = await tx.execute(sql`
    with weighted as (
      select i.event_id, i.source_id,
        max(${BUZZ_WEIGHT_SQL} * power(0.5,
          greatest(0, extract(epoch from (${at} - i.report_at))) / 3600 / ${BUZZ_HALF_LIFE_HOURS}
        )) as weight
      from items i join sources s on s.id = i.source_id
      where i.event_id is not null
        and i.report_at > ${at} - make_interval(hours => ${BUZZ_LOOKBACK_HOURS})
      group by i.event_id, i.source_id
    )
    update events e set buzz = t.buzz, buzz_updated_at = ${at}
    from (select event_id, sum(weight) as buzz from weighted group by event_id) t
    where e.id = t.event_id
  `);
    await tx
      .update(events)
      .set({ buzz: 0, buzzUpdatedAt: now })
      .where(
        and(
          sql`${events.buzz} > 0`,
          sql`(${events.buzzUpdatedAt} is null or ${events.buzzUpdatedAt} < ${at})`,
        ),
      );
    return updated.rowCount ?? 0;
  });
}

const eventCard = {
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
};

export async function listHotEvents(
  db: Database,
  now: Date,
  options: { domain?: DomainSlug | undefined; limit: number },
) {
  const since = new Date(now.getTime() - HOTSPOT_WINDOW_HOURS * 3_600_000);
  const hot = and(gte(events.lastItemAt, since), gte(events.sourceCount, HOTSPOT_MIN_SOURCES));
  if (options.domain) {
    return db
      .select(eventCard)
      .from(events)
      .where(and(hot, sql`${options.domain} = any(${events.domains})`))
      .orderBy(desc(events.buzz), desc(events.lastItemAt))
      .limit(options.limit);
  }
  const [domains, candidates] = await Promise.all([
    listDomains(db),
    db
      .select(eventCard)
      .from(events)
      .where(
        sql`${events.id} in (
          select id from (
            select e.id, row_number() over (partition by d.slug order by e.buzz desc, e.last_item_at desc) as rn
            from events e cross join lateral unnest(e.domains) as d(slug)
            where e.last_item_at >= ${since.toISOString()}::timestamptz
              and e.source_count >= ${HOTSPOT_MIN_SOURCES}
          ) ranked
          where rn <= ${options.limit}
        )`,
      )
      .orderBy(desc(events.buzz), desc(events.lastItemAt)),
  ]);
  return balanceByDomain(
    candidates,
    (event) => event.domains,
    domains.map((domain) => domain.slug),
    options.limit,
  );
}

export async function hotBuzzCeilings(db: Database, now: Date): Promise<Record<string, number>> {
  const since = new Date(now.getTime() - HOTSPOT_WINDOW_HOURS * 3_600_000);
  const rows = await db.execute<{ slug: string; ceiling: number }>(sql`
    select d.slug, max(e.buzz)::float as ceiling
    from events e cross join lateral unnest(e.domains) as d(slug)
    where e.last_item_at >= ${since.toISOString()}::timestamptz
      and e.source_count >= ${HOTSPOT_MIN_SOURCES}
    group by d.slug
  `);
  return Object.fromEntries(rows.rows.map((row) => [row.slug, row.ceiling]));
}

export type EventCard = Awaited<ReturnType<typeof listHotEvents>>[number];

export async function getEventDetail(db: Database, eventId: number) {
  const [event] = await db
    .select({
      ...eventCard,
      firstReportItemId: events.firstReportItemId,
      officialItemId: events.officialItemId,
    })
    .from(events)
    .where(eq(events.id, eventId));
  if (!event) return undefined;
  const timeline = await db
    .select({
      id: items.id,
      url: items.url,
      title: items.title,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      importance: items.importance,
      reportAt: items.reportAt,
      isOfficial: items.isOfficial,
      tags: items.tags,
      sourceName: sources.name,
      sourceType: sources.type,
      sourceTier: sources.tier,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(eq(items.eventId, eventId))
    .orderBy(desc(items.reportAt), desc(items.id));
  return { event, timeline };
}

export type EventDetail = NonNullable<Awaited<ReturnType<typeof getEventDetail>>>;

export async function listEventsFirstReportedBetween(db: Database, from: Date, to: Date) {
  return db
    .select(eventCard)
    .from(events)
    .where(and(gte(events.firstReportedAt, from), lt(events.firstReportedAt, to)));
}

/** 按发布时间算：晚发现的条目也可能成为当天事件的首报 */
export async function countUnsettledItems(db: Database, before: Date): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(items)
    .where(
      and(
        sql`coalesce(${items.publishedAt}, ${items.discoveredAt}) < ${before.toISOString()}::timestamptz`,
        sql`(${items.stage} in ('extract', 'enrich', 'embed') or (${items.stage} = 'done' and ${items.clusteredAt} is null))`,
      ),
    );
  return row?.count ?? 0;
}

export async function saveDailyBrief(
  db: Database,
  brief: typeof dailyBriefs.$inferInsert,
): Promise<void> {
  await db
    .insert(dailyBriefs)
    .values(brief)
    .onConflictDoUpdate({
      target: dailyBriefs.day,
      set: {
        intro: brief.intro,
        entries: brief.entries,
        model: brief.model,
        coversUntil: brief.coversUntil,
        final: brief.final ?? true,
        generatedAt: sql`now()`,
      },
    });
}

export async function getDailyBriefEdition(db: Database, day: string) {
  const [row] = await db.select().from(dailyBriefs).where(eq(dailyBriefs.day, day));
  return row;
}

export async function getDailyBrief(db: Database, day?: string) {
  const [brief] = await db
    .select()
    .from(dailyBriefs)
    .where(day ? eq(dailyBriefs.day, day) : undefined)
    .orderBy(desc(dailyBriefs.day))
    .limit(1);
  if (!brief) return undefined;
  const ids = brief.entries.map((entry) => entry.eventId);
  const [cards, [previous], [next]] = await Promise.all([
    ids.length > 0 ? db.select(eventCard).from(events).where(inArray(events.id, ids)) : [],
    db
      .select({ day: dailyBriefs.day })
      .from(dailyBriefs)
      .where(lt(dailyBriefs.day, brief.day))
      .orderBy(desc(dailyBriefs.day))
      .limit(1),
    db
      .select({ day: dailyBriefs.day })
      .from(dailyBriefs)
      .where(sql`${dailyBriefs.day} > ${brief.day}`)
      .orderBy(asc(dailyBriefs.day))
      .limit(1),
  ]);
  const byId = new Map(cards.map((card) => [card.id, card]));
  return {
    day: brief.day,
    intro: brief.intro,
    generatedAt: brief.generatedAt,
    coversUntil: brief.coversUntil,
    final: brief.final,
    entries: brief.entries.flatMap((entry) => {
      const event = byId.get(entry.eventId);
      return event ? [{ comment: entry.comment, domain: entry.domain ?? null, event }] : [];
    }),
    previousDay: previous?.day ?? null,
    nextDay: next?.day ?? null,
  };
}

export type DailyBrief = NonNullable<Awaited<ReturnType<typeof getDailyBrief>>>;

export async function getEventStats(db: Database, now: Date) {
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const [[counts], briefs] = await Promise.all([
    db
      .select({
        unclustered: sql<number>`(select count(*)::int from ${items} where ${items.stage} = 'done' and ${items.clusteredAt} is null)`,
        topics: sql<number>`(select count(*)::int from topics where status = 'active')`,
        events: sql<number>`count(*)::int`,
        newEvents: sql<number>`count(*) filter (where ${events.createdAt} >= ${since.toISOString()}::timestamptz)::int`,
        hot: sql<number>`count(*) filter (where ${events.lastItemAt} >= ${new Date(now.getTime() - HOTSPOT_WINDOW_HOURS * 3_600_000).toISOString()}::timestamptz and ${events.sourceCount} >= ${HOTSPOT_MIN_SOURCES})::int`,
      })
      .from(events),
    db
      .select({
        day: dailyBriefs.day,
        model: dailyBriefs.model,
        generatedAt: dailyBriefs.generatedAt,
        size: sql<number>`jsonb_array_length(${dailyBriefs.entries})::int`,
      })
      .from(dailyBriefs)
      .orderBy(desc(dailyBriefs.day))
      .limit(7),
  ]);
  return { ...counts!, briefs };
}

export type EventStats = Awaited<ReturnType<typeof getEventStats>>;

export async function mergeEvents(db: Database, keepId: number, otherId: number): Promise<void> {
  if (keepId === otherId) throw new Error('不能把事件合并到自己');
  await db.transaction(async (tx) => {
    const found = await tx
      .select({ id: events.id })
      .from(events)
      .where(inArray(events.id, [keepId, otherId]));
    if (found.length !== 2) throw new Error(`事件 ${keepId} 或 ${otherId} 不存在`);
    await tx.update(items).set({ eventId: keepId }).where(eq(items.eventId, otherId));
    const briefs = await tx
      .select()
      .from(dailyBriefs)
      .where(sql`${dailyBriefs.entries} @> ${JSON.stringify([{ eventId: otherId }])}::jsonb`);
    for (const brief of briefs) {
      const seen = new Set<number>();
      const entries = brief.entries.flatMap((entry) => {
        const eventId = entry.eventId === otherId ? keepId : entry.eventId;
        if (seen.has(eventId)) return [];
        seen.add(eventId);
        return [{ ...entry, eventId }];
      });
      await tx.update(dailyBriefs).set({ entries }).where(eq(dailyBriefs.day, brief.day));
    }
    await refreshEvent(tx, otherId);
    await refreshEvent(tx, keepId);
  });
}

export async function splitEvent(
  db: Database,
  eventId: number,
  itemIds: readonly number[],
): Promise<number> {
  return db.transaction(async (tx) => {
    const moving = await tx
      .select({
        id: items.id,
        titleZh: items.titleZh,
        importance: items.importance,
        itemDomains: items.itemDomains,
        reportAt: items.reportAt,
        tier: sources.tier,
      })
      .from(items)
      .innerJoin(sources, eq(sources.id, items.sourceId))
      .where(and(eq(items.eventId, eventId), inArray(items.id, [...itemIds])));
    if (moving.length !== itemIds.length) throw new Error(`有条目不属于事件 ${eventId}`);
    const [counted] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(items)
      .where(eq(items.eventId, eventId));
    if (counted?.total === moving.length) throw new Error('不能把事件的全部条目都拆出去');
    const seed = moving[0]!;
    const [created] = await tx
      .insert(events)
      .values({
        titleZh: seed.titleZh ?? '',
        domains: seed.itemDomains ?? [],
        importance: seed.importance ?? 0,
        bestTier: seed.tier,
        firstReportedAt: seed.reportAt ?? new Date(),
        itemCount: moving.length,
        sourceCount: 1,
        lastItemAt: seed.reportAt ?? new Date(),
      })
      .returning({ id: events.id });
    await tx
      .update(items)
      .set({ eventId: created!.id })
      .where(inArray(items.id, [...itemIds]));
    await refreshEvent(tx, created!.id);
    await refreshEvent(tx, eventId);
    return created!.id;
  });
}

export async function detachItem(db: Database, itemId: number): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ eventId: items.eventId })
      .from(items)
      .where(eq(items.id, itemId));
    if (!row?.eventId) return null;
    await tx.update(items).set({ eventId: null }).where(eq(items.id, itemId));
    await refreshEvent(tx, row.eventId);
    return row.eventId;
  });
}

export async function listEventsForReview(db: Database, since: Date) {
  const rows = await db
    .select({
      eventId: events.id,
      eventTitle: events.titleZh,
      itemId: items.id,
      itemTitle: items.titleZh,
      sourceName: sources.name,
      reportAt: items.reportAt,
    })
    .from(events)
    .innerJoin(items, eq(items.eventId, events.id))
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(gte(events.lastItemAt, since))
    .orderBy(desc(events.lastItemAt), events.id, asc(items.reportAt));
  const grouped = new Map<
    number,
    {
      id: number;
      title: string;
      items: { id: number; title: string; source: string; at: Date | null }[];
    }
  >();
  for (const row of rows) {
    const event = grouped.get(row.eventId) ?? { id: row.eventId, title: row.eventTitle, items: [] };
    event.items.push({
      id: row.itemId,
      title: row.itemTitle ?? '',
      source: row.sourceName,
      at: row.reportAt,
    });
    grouped.set(row.eventId, event);
  }
  return [...grouped.values()];
}

export async function findMergeSuspects(
  db: Database,
  since: Date,
  minSimilarity: number,
  limit: number,
) {
  const result = await db.execute<{ a: number; b: number; similarity: number }>(sql`
    with recent as (
      select i.event_id, i.embedding, i.report_at from ${items} i
      join ${events} e on e.id = i.event_id
      where e.last_item_at >= ${since.toISOString()}::timestamptz
    )
    select x.event_id as a, y.event_id as b, max(1 - (x.embedding <=> y.embedding)) as similarity
    from recent x join recent y on x.event_id < y.event_id
      and abs(extract(epoch from (x.report_at - y.report_at))) <= ${EVENT_WINDOW_HOURS * 3600}
    group by x.event_id, y.event_id
    having max(1 - (x.embedding <=> y.embedding)) >= ${minSimilarity}
    order by similarity desc
    limit ${limit}
  `);
  return result.rows.map((row) => ({ ...row, similarity: Number(row.similarity) }));
}

export async function findSplitSuspects(
  db: Database,
  since: Date,
  maxSimilarity: number,
  limit: number,
) {
  const result = await db.execute<{ eventId: number; itemId: number; similarity: number }>(sql`
    with recent as (
      select i.id, i.event_id, i.embedding from ${items} i
      join ${events} e on e.id = i.event_id
      where e.last_item_at >= ${since.toISOString()}::timestamptz and e.item_count > 1
    )
    select x.event_id as "eventId", x.id as "itemId", max(1 - (x.embedding <=> y.embedding)) as similarity
    from recent x join recent y on x.event_id = y.event_id and x.id <> y.id
    group by x.event_id, x.id
    having max(1 - (x.embedding <=> y.embedding)) < ${maxSimilarity}
    order by similarity
    limit ${limit}
  `);
  return result.rows.map((row) => ({ ...row, similarity: Number(row.similarity) }));
}

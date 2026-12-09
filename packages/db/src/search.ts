import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Database } from './client';
import { events, items, sources } from './schema';

function terms(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((term) => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
}

function matchAll(fields: SQL, query: string): SQL | undefined {
  const patterns = terms(query);
  if (patterns.length === 0) return undefined;
  return and(...patterns.map((pattern) => sql`${fields} ilike ${pattern}`));
}

export async function searchEvents(db: Database, query: string, limit: number) {
  const where = matchAll(sql`concat_ws(' ', ${events.titleZh}, ${events.summaryZh})`, query);
  if (!where) return [];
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
    .from(events)
    .where(where)
    .orderBy(desc(events.lastItemAt))
    .limit(limit);
}

export async function searchItems(db: Database, query: string, limit: number) {
  const where = matchAll(
    sql`concat_ws(' ', ${items.title}, ${items.titleZh}, ${items.summaryZh})`,
    query,
  );
  if (!where) return [];
  const at = sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`;
  return db
    .select({
      id: items.id,
      url: items.url,
      title: items.title,
      titleZh: items.titleZh,
      summaryZh: items.summaryZh,
      importance: items.importance,
      itemDomains: items.itemDomains,
      language: items.language,
      tags: items.tags,
      eventId: items.eventId,
      at: at.mapWith(items.discoveredAt),
      sourceName: sources.name,
      sourceType: sources.type,
      sourceTier: sources.tier,
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(and(eq(items.stage, 'done'), sql`cardinality(${items.itemDomains}) > 0`, where))
    .orderBy(desc(at))
    .limit(limit);
}

export type ItemSearchResult = Awaited<ReturnType<typeof searchItems>>[number];

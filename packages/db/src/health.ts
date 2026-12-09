import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from './client';
import { items, sources } from './schema';

export async function listSourceHealth(db: Database) {
  const recentItems = db
    .select({
      sourceId: items.sourceId,
      count: sql<number>`count(*)::int`.as('count'),
    })
    .from(items)
    .where(sql`${items.discoveredAt} > now() - interval '7 days'`)
    .groupBy(items.sourceId)
    .as('recent_items');

  return db
    .select({
      id: sources.id,
      slug: sources.slug,
      name: sources.name,
      type: sources.type,
      domains: sources.domains,
      tier: sources.tier,
      enabled: sources.enabled,
      health: sources.health,
      consecutiveFailures: sources.consecutiveFailures,
      lastFetchedAt: sources.lastFetchedAt,
      lastSucceededAt: sources.lastSucceededAt,
      intervalMinutes: sources.intervalMinutes,
      itemsLast7Days: sql<number>`coalesce(${recentItems.count}, 0)`,
    })
    .from(sources)
    .leftJoin(recentItems, eq(recentItems.sourceId, sources.id))
    .orderBy(
      desc(sources.enabled),
      sql`case ${sources.health} when 'broken' then 0 when 'failing' then 1 when 'pending' then 2 else 3 end`,
      sources.name,
    );
}

export type SourceHealthRow = Awaited<ReturnType<typeof listSourceHealth>>[number];

export async function getHealthSummary(db: Database) {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      enabled: sql<number>`count(*) filter (where ${sources.enabled})::int`,
      healthy: sql<number>`count(*) filter (where ${sources.enabled} and ${sources.health} = 'healthy')::int`,
      failing: sql<number>`count(*) filter (where ${sources.enabled} and ${sources.health} = 'failing')::int`,
      broken: sql<number>`count(*) filter (where ${sources.enabled} and ${sources.health} = 'broken')::int`,
      pending: sql<number>`count(*) filter (where ${sources.enabled} and ${sources.health} = 'pending')::int`,
    })
    .from(sources);
  const [itemCount] = await db
    .select({
      total: sql<number>`count(*)::int`,
      last24h: sql<number>`count(*) filter (where ${items.discoveredAt} > now() - interval '24 hours')::int`,
    })
    .from(items);
  return { sources: row!, items: itemCount! };
}

export async function listRecentItems(db: Database, sourceId: number, limit = 20) {
  return db
    .select({
      id: items.id,
      title: items.title,
      url: items.url,
      publishedAt: items.publishedAt,
      discoveredAt: items.discoveredAt,
    })
    .from(items)
    .where(eq(items.sourceId, sourceId))
    .orderBy(desc(sql`coalesce(${items.publishedAt}, ${items.discoveredAt})`), desc(items.id))
    .limit(limit);
}

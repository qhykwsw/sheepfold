import {
  EntityConfig,
  entitySources,
  type EntityMatcher,
  type EntitySeed,
  type PlatformAccountSeed,
} from '@sheepfold/domain';
import { and, asc, eq, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { Database } from './client';
import { domains, entities, platformAccounts } from './schema';
import { syncSeedSources } from './sources';

export type EntityRow = typeof entities.$inferSelect;
export type PlatformAccountRow = typeof platformAccounts.$inferSelect;

export async function syncEntities(db: Database, seeds: readonly EntitySeed[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const seed of seeds) {
      const values = {
        domain: seed.domain,
        name: seed.name,
        kind: seed.kind,
        aliases: seed.aliases,
        tier: seed.tier,
        accounts: seed.accounts,
        earningsSegment: seed.earningsSegment ?? null,
        position: seed.position,
        archivedAt: null,
      };
      await tx
        .insert(entities)
        .values({ slug: seed.slug, ...values })
        .onConflictDoUpdate({ target: entities.slug, set: values });
    }
    await tx
      .update(entities)
      .set({ archivedAt: sql`now()` })
      .where(
        and(
          isNull(entities.archivedAt),
          seeds.length > 0
            ? notInArray(
                entities.slug,
                seeds.map((s) => s.slug),
              )
            : undefined,
        ),
      );
  });
}

export async function syncPlatformAccounts(
  db: Database,
  seeds: readonly PlatformAccountSeed[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const seed of seeds) {
      const known = seed.externalId
        ? {
            externalId: seed.externalId,
            linkedAt: sql`coalesce(${platformAccounts.linkedAt}, now())`,
          }
        : {};
      await tx
        .insert(platformAccounts)
        .values({
          platform: seed.platform,
          handle: seed.handle,
          domain: seed.domain,
          entitySlug: seed.entity,
          ...(seed.externalId ? { externalId: seed.externalId, linkedAt: new Date() } : {}),
        })
        .onConflictDoUpdate({
          target: [platformAccounts.platform, platformAccounts.handle],
          set: { domain: seed.domain, entitySlug: seed.entity, archivedAt: null, ...known },
        });
    }
    const keep = seeds.map((s) => `${s.platform}:${s.handle}`);
    await tx
      .update(platformAccounts)
      .set({ archivedAt: sql`now()` })
      .where(
        and(
          isNull(platformAccounts.archivedAt),
          keep.length > 0
            ? sql`${platformAccounts.platform} || ':' || ${platformAccounts.handle} not in ${keep}`
            : undefined,
        ),
      );
  });
}

export async function getWechatFeedIds(db: Database): Promise<Map<string, string>> {
  const rows = await db
    .select({ handle: platformAccounts.handle, feedId: platformAccounts.externalId })
    .from(platformAccounts)
    .where(and(eq(platformAccounts.platform, 'wechat'), isNotNull(platformAccounts.externalId)));
  return new Map(rows.map((row) => [row.handle, row.feedId!]));
}

export async function listEntityMatchers(db: Database): Promise<EntityMatcher[]> {
  const rows = await db
    .select()
    .from(entities)
    .where(isNull(entities.archivedAt))
    .orderBy(asc(entities.position));
  return rows.map((row) => ({
    slug: row.slug,
    domain: row.domain,
    name: row.name,
    kind: row.kind,
    aliases: row.aliases,
    xHandles: (row.accounts.x ?? []).map((handle) => handle.toLowerCase()),
  }));
}

export async function listOfficialXHandles(db: Database): Promise<Set<string>> {
  const matchers = await listEntityMatchers(db);
  return new Set(matchers.filter((m) => m.kind === 'organization').flatMap((m) => m.xHandles));
}

export async function listPendingPlatformAccounts(
  db: Database,
  platform: 'x' | 'wechat',
): Promise<PlatformAccountRow[]> {
  return db
    .select()
    .from(platformAccounts)
    .where(
      and(
        eq(platformAccounts.platform, platform),
        isNull(platformAccounts.linkedAt),
        isNull(platformAccounts.archivedAt),
      ),
    )
    .orderBy(sql`${platformAccounts.lastAttemptAt} asc nulls first`, asc(platformAccounts.id));
}

export async function recordPlatformAccountAttempt(
  db: Database,
  id: number,
  result: { linked: true; externalId?: string } | { linked: false; error: string },
  now: Date,
): Promise<void> {
  await db
    .update(platformAccounts)
    .set(
      result.linked
        ? {
            linkedAt: now,
            lastAttemptAt: now,
            lastError: null,
            ...(result.externalId ? { externalId: result.externalId } : {}),
          }
        : { lastAttemptAt: now, lastError: result.error.slice(0, 500) },
    )
    .where(eq(platformAccounts.id, id));
}

export async function getPlatformAccountSummary(db: Database) {
  return db
    .select({
      platform: platformAccounts.platform,
      linked: sql<number>`count(*) filter (where ${platformAccounts.linkedAt} is not null)`.mapWith(
        Number,
      ),
      pending: sql<number>`count(*) filter (where ${platformAccounts.linkedAt} is null)`.mapWith(
        Number,
      ),
      lastError: sql<
        string | null
      >`(array_agg(${platformAccounts.lastError} order by ${platformAccounts.lastAttemptAt} desc nulls last) filter (where ${platformAccounts.lastError} is not null))[1]`,
      lastAttemptAt: sql<Date | null>`max(${platformAccounts.lastAttemptAt})`.mapWith((v) =>
        v ? new Date(v) : null,
      ),
    })
    .from(platformAccounts)
    .where(isNull(platformAccounts.archivedAt))
    .groupBy(platformAccounts.platform);
}

export async function syncEntitySources(db: Database, entitySlug: string): Promise<void> {
  const [row] = await db
    .select({ entity: entities, domainName: domains.name })
    .from(entities)
    .innerJoin(domains, eq(domains.slug, entities.domain))
    .where(eq(entities.slug, entitySlug));
  if (!row) return;
  const seeds = entitySources(
    { slug: row.entity.domain, name: row.domainName },
    [
      EntityConfig.parse({
        ...row.entity,
        accounts: row.entity.accounts,
        earningsSegment: row.entity.earningsSegment ?? undefined,
      }),
    ],
    await getWechatFeedIds(db),
  ).filter((seed) => seed.entity === entitySlug);
  await syncSeedSources(db, seeds);
}

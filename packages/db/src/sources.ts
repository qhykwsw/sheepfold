import type { SourceConfig, SourceSeed, SourceTier } from '@sheepfold/domain';
import { and, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import type { Database, Executor } from './client';
import { sourceConfigs, sources } from './schema';

export type SourceRow = typeof sources.$inferSelect;

export interface SeedResult {
  created: number;
  updated: number;
  configVersionsAdded: number;
}

/** 只和上一个 seed 版本比，清单没改就不追加新版本，不会覆盖 agent 修好的配置 */
export async function syncSeedSources(db: Database, seeds: SourceSeed[]): Promise<SeedResult> {
  const result: SeedResult = { created: 0, updated: 0, configVersionsAdded: 0 };
  for (const seed of seeds) {
    await db.transaction(async (tx) => {
      // 级别和启用状态只在新建时取清单里的值，之后以后台的调整为准
      const attributes = {
        name: seed.name,
        type: seed.type,
        domains: seed.domains,
        language: seed.language,
        intervalMinutes: seed.intervalMinutes,
        notes: seed.notes ?? null,
        entitySlug: seed.entity ?? null,
      };
      const [existing] = await tx.select().from(sources).where(eq(sources.slug, seed.slug));
      let sourceId: number;
      if (existing) {
        await tx.update(sources).set(attributes).where(eq(sources.id, existing.id));
        sourceId = existing.id;
        result.updated += 1;
      } else {
        const [inserted] = await tx
          .insert(sources)
          .values({ slug: seed.slug, enabled: seed.enabled, tier: seed.tier, ...attributes })
          .returning({ id: sources.id });
        sourceId = inserted!.id;
        result.created += 1;
      }

      const [lastSeedConfig] = await tx
        .select({ spec: sourceConfigs.spec })
        .from(sourceConfigs)
        .where(and(eq(sourceConfigs.sourceId, sourceId), eq(sourceConfigs.author, 'seed')))
        .orderBy(desc(sourceConfigs.version))
        .limit(1);
      if (!lastSeedConfig || !isDeepStrictEqual(lastSeedConfig.spec, seed.config)) {
        await addConfigVersion(tx, sourceId, seed.config, 'seed', '信源清单同步');
        result.configVersionsAdded += 1;
      }
    });
  }
  return result;
}

export async function addConfigVersion(
  db: Executor,
  sourceId: number,
  spec: SourceConfig,
  author: 'seed' | 'human' | 'agent',
  note?: string,
): Promise<number> {
  const [row] = await db
    .insert(sourceConfigs)
    .values({
      sourceId,
      spec,
      author,
      note: note ?? null,
      version: sql`(select coalesce(max(${sourceConfigs.version}), 0) + 1 from ${sourceConfigs} where ${sourceConfigs.sourceId} = ${sourceId})`,
    })
    .returning({ id: sourceConfigs.id });
  await db.update(sources).set({ currentConfigId: row!.id }).where(eq(sources.id, sourceId));
  return row!.id;
}

export async function claimDueSources(db: Database, now: Date): Promise<SourceRow[]> {
  return db
    .update(sources)
    .set({
      nextFetchAt: sql`${now.toISOString()}::timestamptz + make_interval(mins => ${sources.intervalMinutes})`,
    })
    .where(
      and(
        eq(sources.enabled, true),
        or(isNull(sources.nextFetchAt), lte(sources.nextFetchAt, now)),
      ),
    )
    .returning();
}

export async function getSourceWithConfig(db: Database, sourceId: number) {
  const [row] = await db
    .select({ source: sources, config: sourceConfigs })
    .from(sources)
    .leftJoin(sourceConfigs, eq(sourceConfigs.id, sources.currentConfigId))
    .where(eq(sources.id, sourceId));
  return row;
}

export async function setSourceEnabled(db: Database, sourceId: number, enabled: boolean) {
  await db
    .update(sources)
    .set({ enabled, ...(enabled ? { nextFetchAt: null } : {}) })
    .where(eq(sources.id, sourceId));
}

export async function setSourceTier(db: Database, sourceId: number, tier: SourceTier) {
  await db.update(sources).set({ tier }).where(eq(sources.id, sourceId));
}

export async function listSourceConfigs(db: Database, sourceId: number) {
  return db
    .select()
    .from(sourceConfigs)
    .where(eq(sourceConfigs.sourceId, sourceId))
    .orderBy(desc(sourceConfigs.version));
}

export async function findSourceBySlug(db: Database, slug: string) {
  const [row] = await db.select().from(sources).where(eq(sources.slug, slug));
  return row;
}

export async function switchSourceConfig(
  db: Database,
  sourceId: number,
  spec: SourceConfig,
  author: 'human' | 'agent',
  note: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    const configId = await addConfigVersion(tx, sourceId, spec, author, note);
    await tx
      .update(sources)
      .set({ health: 'pending', consecutiveFailures: 0, nextFetchAt: null })
      .where(eq(sources.id, sourceId));
    return configId;
  });
}

export async function rollbackSourceConfig(
  db: Database,
  sourceId: number,
  configId: number,
): Promise<number> {
  const [target] = await db
    .select()
    .from(sourceConfigs)
    .where(and(eq(sourceConfigs.id, configId), eq(sourceConfigs.sourceId, sourceId)));
  if (!target) throw new Error('找不到这个配置版本');
  return switchSourceConfig(db, sourceId, target.spec, 'human', `回滚到 v${target.version}`);
}

export async function listWechatSources(db: Database) {
  return db
    .select({ sourceId: sources.id, feedId: sql<string>`${sourceConfigs.spec}->>'feedId'` })
    .from(sources)
    .innerJoin(sourceConfigs, eq(sourceConfigs.id, sources.currentConfigId))
    .where(and(eq(sources.enabled, true), sql`${sourceConfigs.spec}->>'kind' = 'wechat'`))
    .orderBy(sources.id);
}

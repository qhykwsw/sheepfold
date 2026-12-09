import type { DomainSeed } from '@sheepfold/domain';
import { and, asc, isNull, notInArray, sql } from 'drizzle-orm';
import type { Database } from './client';
import { domains } from './schema';

export type DomainRow = typeof domains.$inferSelect;

export async function syncDomains(db: Database, seeds: readonly DomainSeed[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const seed of seeds) {
      await tx
        .insert(domains)
        .values({ ...seed, archivedAt: null })
        .onConflictDoUpdate({
          target: domains.slug,
          set: {
            name: seed.name,
            description: seed.description,
            importanceCriteria: seed.importanceCriteria,
            briefLimit: seed.briefLimit,
            position: seed.position,
            archivedAt: null,
          },
        });
    }
    await tx
      .update(domains)
      .set({ archivedAt: sql`now()` })
      .where(
        and(
          isNull(domains.archivedAt),
          seeds.length > 0
            ? notInArray(
                domains.slug,
                seeds.map((s) => s.slug),
              )
            : undefined,
        ),
      );
  });
}

export async function listDomains(db: Database): Promise<DomainRow[]> {
  return db.select().from(domains).where(isNull(domains.archivedAt)).orderBy(asc(domains.position));
}

export async function getDomainNames(db: Database): Promise<Record<string, string>> {
  const rows = await db.select({ slug: domains.slug, name: domains.name }).from(domains);
  return Object.fromEntries(rows.map((row) => [row.slug, row.name]));
}

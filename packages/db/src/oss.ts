import { OSS_ACTIVE_DAYS, type GithubRepo, type OssCategory } from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from './client';
import { ossProjects, ossStarSnapshots } from './schema';

const statsOf = (repo: GithubRepo, now: Date) => ({
  fullName: repo.fullName,
  description: repo.description,
  homepage: repo.homepage,
  language: repo.language,
  topics: repo.topics,
  stars: repo.stars,
  repoCreatedAt: repo.createdAt,
  pushedAt: repo.pushedAt,
  archived: repo.archived,
  statsAt: now,
});

export async function saveOssRepos(
  db: Database,
  repos: readonly GithubRepo[],
  now: Date,
): Promise<number> {
  let added = 0;
  // 同一批里可能有重复：几个搜索词会搜到同一个仓库
  const unique = [...new Map(repos.map((repo) => [repo.githubId, repo])).values()];
  for (let start = 0; start < unique.length; start += 500) {
    const rows = await db
      .insert(ossProjects)
      .values(
        unique.slice(start, start + 500).map((repo) => ({
          githubId: repo.githubId,
          ...statsOf(repo, now),
          firstSeenAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: ossProjects.githubId,
        set: {
          fullName: sql`excluded.full_name`,
          description: sql`excluded.description`,
          homepage: sql`excluded.homepage`,
          language: sql`excluded.language`,
          topics: sql`excluded.topics`,
          stars: sql`excluded.stars`,
          pushedAt: sql`excluded.pushed_at`,
          archived: sql`excluded.archived`,
          statsAt: sql`excluded.stats_at`,
          descriptionZh: sql`case when ${ossProjects.description} is distinct from excluded.description then null else ${ossProjects.descriptionZh} end`,
        },
      })
      .returning({ inserted: sql<boolean>`xmax = 0` });
    added += rows.filter((row) => row.inserted).length;
  }
  return added;
}

export async function hasOssProjects(db: Database): Promise<boolean> {
  const [row] = await db.select({ id: ossProjects.id }).from(ossProjects).limit(1);
  return row !== undefined;
}

export async function listOssToClassify(db: Database, limit: number) {
  return db
    .select({
      id: ossProjects.id,
      fullName: ossProjects.fullName,
      description: ossProjects.description,
      language: ossProjects.language,
      topics: ossProjects.topics,
    })
    .from(ossProjects)
    .where(isNull(ossProjects.classifiedAt))
    .orderBy(desc(ossProjects.stars))
    .limit(limit);
}

export async function listOssToTranslate(db: Database, limit: number) {
  return db
    .select({
      id: ossProjects.id,
      fullName: ossProjects.fullName,
      description: ossProjects.description,
      language: ossProjects.language,
      topics: ossProjects.topics,
      category: ossProjects.category,
    })
    .from(ossProjects)
    .where(
      and(
        isNotNull(ossProjects.category),
        isNull(ossProjects.descriptionZh),
        isNotNull(ossProjects.classifiedAt),
      ),
    )
    .orderBy(desc(ossProjects.stars))
    .limit(limit);
}

export async function saveOssClassification(
  db: Database,
  id: number,
  result: { category: OssCategory | null; descriptionZh: string | null },
  now: Date,
) {
  await db
    .update(ossProjects)
    .set({ category: result.category, descriptionZh: result.descriptionZh, classifiedAt: now })
    .where(eq(ossProjects.id, id));
}

export async function findOssByNames(db: Database, fullNames: readonly string[]) {
  if (fullNames.length === 0) return [];
  return db
    .select({ id: ossProjects.id, fullName: ossProjects.fullName })
    .from(ossProjects)
    .where(
      inArray(
        sql`lower(${ossProjects.fullName})`,
        fullNames.map((name) => name.toLowerCase()),
      ),
    );
}

export async function listOssTracked(db: Database) {
  return db
    .select({ id: ossProjects.id, githubId: ossProjects.githubId, statsAt: ossProjects.statsAt })
    .from(ossProjects)
    .where(isNotNull(ossProjects.category));
}

export async function snapshotOssStars(db: Database, day: string, weekAgoDay: string) {
  await db.execute(sql`
    insert into ${ossStarSnapshots} (project_id, day, stars)
    select id, ${day}::date, stars from ${ossProjects} where category is not null
    on conflict (project_id, day) do update set stars = excluded.stars`);
  await db.execute(sql`
    update ${ossProjects} p set stars_week_ago = s.stars
    from ${ossStarSnapshots} s
    where s.project_id = p.id and s.day = ${weekAgoDay}::date
      and p.stars_week_ago is distinct from s.stars`);
}

export async function listOssWithoutGrowth(db: Database, limit: number) {
  return db
    .select({ id: ossProjects.id, fullName: ossProjects.fullName, stars: ossProjects.stars })
    .from(ossProjects)
    .where(and(isNotNull(ossProjects.category), isNull(ossProjects.starsWeekAgo)))
    .orderBy(desc(ossProjects.stars))
    .limit(limit);
}

export async function saveOssWeekAgo(
  db: Database,
  id: number,
  weekAgoDay: string,
  starsWeekAgo: number,
) {
  await db.transaction(async (tx) => {
    await tx.update(ossProjects).set({ starsWeekAgo }).where(eq(ossProjects.id, id));
    await tx
      .insert(ossStarSnapshots)
      .values({ projectId: id, day: weekAgoDay, stars: starsWeekAgo })
      .onConflictDoNothing();
  });
}

export async function pruneOssSnapshots(db: Database, beforeDay: string) {
  await db.execute(sql`delete from ${ossStarSnapshots} where day < ${beforeDay}::date`);
}

const card = {
  id: ossProjects.id,
  fullName: ossProjects.fullName,
  description: ossProjects.description,
  descriptionZh: ossProjects.descriptionZh,
  homepage: ossProjects.homepage,
  language: ossProjects.language,
  topics: ossProjects.topics,
  category: ossProjects.category,
  stars: ossProjects.stars,
  growth: sql<number | null>`(${ossProjects.stars} - ${ossProjects.starsWeekAgo})`,
  repoCreatedAt: ossProjects.repoCreatedAt,
  pushedAt: ossProjects.pushedAt,
};

export async function listOssProjects(
  db: Database,
  options: {
    categories: readonly OssCategory[];
    sort: 'growth' | 'stars';
    limit: number;
    now: Date;
  },
) {
  if (options.categories.length === 0) return [];
  const active = new Date(options.now.getTime() - OSS_ACTIVE_DAYS * 86_400_000);
  return db
    .select(card)
    .from(ossProjects)
    .where(
      and(
        inArray(ossProjects.category, [...options.categories]),
        eq(ossProjects.archived, false),
        // 一周没更新到的多半已删除或转成私有
        gte(ossProjects.statsAt, new Date(options.now.getTime() - 7 * 86_400_000)),
        options.sort === 'growth'
          ? isNotNull(ossProjects.starsWeekAgo)
          : gte(ossProjects.pushedAt, active),
      ),
    )
    .orderBy(
      options.sort === 'growth'
        ? desc(sql`${ossProjects.stars} - ${ossProjects.starsWeekAgo}`)
        : desc(ossProjects.stars),
      asc(ossProjects.id),
    )
    .limit(options.limit);
}

export type OssProjectCard = Awaited<ReturnType<typeof listOssProjects>>[number];

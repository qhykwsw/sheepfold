import {
  createDb,
  listOssProjects,
  listOssToClassify,
  listOssToTranslate,
  listOssWithoutGrowth,
  requireEnv,
  saveOssClassification,
  saveOssRepos,
  saveOssWeekAgo,
  schema,
  snapshotOssStars,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { GithubRepo } from '@sheepfold/domain';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const now = new Date('2026-11-27T22:20:00Z');

function repo(id: string, patch: Partial<GithubRepo> = {}): GithubRepo {
  return {
    githubId: id,
    fullName: `owner/${id}`,
    description: `${id} description`,
    homepage: null,
    language: 'Python',
    topics: ['llm'],
    stars: 1000,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    pushedAt: new Date('2026-11-20T00:00:00Z'),
    archived: false,
    fork: false,
    ...patch,
  };
}

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(sql`truncate ${schema.ossProjects} restart identity cascade`);
});

describe('开源项目', () => {
  it('同一批里重复的只存一份；再见到时更新星数，简介改了要重写中文简介', async () => {
    const { db } = handle;
    expect(await saveOssRepos(db, [repo('a'), repo('b'), repo('a')], now)).toBe(2);
    const pending = await listOssToClassify(db, 10);
    expect(pending.map((row) => row.fullName).sort()).toEqual(['owner/a', 'owner/b']);
    for (const row of pending) {
      await saveOssClassification(
        db,
        row.id,
        { category: row.fullName === 'owner/a' ? 'llm' : null, descriptionZh: '中文简介' },
        now,
      );
    }
    expect(await listOssToClassify(db, 10)).toEqual([]);

    expect(
      await saveOssRepos(
        db,
        [repo('a', { stars: 1200, description: 'new' }), repo('b', { stars: 1500 })],
        now,
      ),
    ).toBe(0);
    const translate = await listOssToTranslate(db, 10);
    expect(translate.map((row) => row.fullName)).toEqual(['owner/a']);
    const rows = await db.select().from(schema.ossProjects).orderBy(schema.ossProjects.id);
    expect(rows.map((row) => [row.stars, row.descriptionZh])).toEqual([
      [1200, null],
      [1500, '中文简介'],
    ]);
  });

  it('按 7 天前的记录算增速；刚收进来的回补后上增速榜；总星数榜只收一年内有提交的', async () => {
    const { db } = handle;
    await saveOssRepos(
      db,
      [
        repo('old', { stars: 5000 }),
        repo('fresh', { stars: 300 }),
        repo('stale', { stars: 9000, pushedAt: new Date('2025-06-01T00:00:00Z') }),
        repo('gone', { stars: 100, archived: true }),
      ],
      now,
    );
    for (const row of await listOssToClassify(db, 10)) {
      await saveOssClassification(db, row.id, { category: 'agents', descriptionZh: null }, now);
    }
    const [old] = await db
      .select()
      .from(schema.ossProjects)
      .where(sql`full_name = 'owner/old'`);
    await db.insert(schema.ossStarSnapshots).values({
      projectId: old!.id,
      day: '2026-11-21',
      stars: 4000,
    });
    await snapshotOssStars(db, '2026-11-28', '2026-11-21');

    const missing = await listOssWithoutGrowth(db, 10);
    expect(missing.map((row) => row.fullName).sort()).toEqual([
      'owner/fresh',
      'owner/gone',
      'owner/stale',
    ]);
    const fresh = missing.find((row) => row.fullName === 'owner/fresh')!;
    await saveOssWeekAgo(db, fresh.id, '2026-11-21', 50);

    const growth = await listOssProjects(db, {
      categories: ['agents'],
      sort: 'growth',
      limit: 10,
      now,
    });
    expect(growth.map((row) => [row.fullName, row.growth])).toEqual([
      ['owner/old', 1000],
      ['owner/fresh', 250],
    ]);
    const stars = await listOssProjects(db, {
      categories: ['agents'],
      sort: 'stars',
      limit: 10,
      now,
    });
    expect(stars.map((row) => row.fullName)).toEqual(['owner/old', 'owner/fresh']);
    expect(
      await listOssProjects(db, { categories: ['llm'], sort: 'stars', limit: 10, now }),
    ).toEqual([]);
  });
});

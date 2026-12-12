import {
  createDb,
  listAgentActions,
  listOpenCompetitions,
  requireEnv,
  saveCompetitions,
  schema,
  startAgentRun,
  type DbHandle,
} from '@sheepfold/db';
import { runMigrations } from '@sheepfold/db/migrate';
import type { Competition } from '@sheepfold/domain';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommandError } from '../src/commands';
import {
  competitionsDue,
  competitionsHide,
  competitionsSave,
  type CompetitionDeps,
} from '../src/competitions';

const databaseUrl = requireEnv('TEST_DATABASE_URL');
let handle: DbHandle;
const now = new Date('2026-11-26T04:00:00Z');

function deps(overrides: Partial<CompetitionDeps> = {}): CompetitionDeps {
  return {
    db: handle.db,
    fetcher: async () => [],
    runId: null,
    now: () => now,
    reach: async () => null,
    ...overrides,
  };
}

const entry = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'Kiroween 2026',
    kind: 'hackathon',
    organizer: 'Kiro',
    url: 'https://kiroween.example.com/',
    prize: '$100,000',
    prizeUsd: 100000,
    submissionDeadline: '2026-12-04T23:59:00-08:00',
    ...overrides,
  });

const polled: Competition = {
  source: 'kaggle',
  externalId: 'santa-2026',
  name: 'Santa 2026 - The Elf Calculator',
  kind: 'algorithm',
  organizer: 'Kaggle',
  platform: 'Kaggle',
  url: 'https://www.kaggle.com/competitions/santa-2026',
  topics: [],
  summaryZh: null,
  prize: '$50,000',
  prizeUsd: 50000,
  startsAt: null,
  registrationDeadline: new Date('2027-01-21T23:59:00Z'),
  submissionDeadline: new Date('2027-01-28T23:59:00Z'),
  restrictions: null,
  needsReview: null,
};

beforeAll(async () => {
  await runMigrations(databaseUrl);
  handle = createDb(databaseUrl);
});

afterAll(async () => {
  await handle.close();
});

beforeEach(async () => {
  await handle.db.execute(
    sql`truncate ${schema.competitions}, ${schema.agentActions}, ${schema.agentRuns} restart identity cascade`,
  );
});

describe('competitions save', () => {
  it('收录后在办列表里能看到，同一个链接再存是更新并留痕', async () => {
    expect(await competitionsSave(deps(), entry(), '官网', null)).toContain('已收录');
    expect(
      await competitionsSave(
        deps(),
        entry({ url: 'https://www.kiroween.example.com', prize: '$120,000' }),
        '奖金涨了',
        null,
      ),
    ).toContain('已更新');
    const rows = await listOpenCompetitions(handle.db, now);
    expect(rows.map((row) => [row.name, row.prize, row.source])).toEqual([
      ['Kiroween 2026', '$120,000', 'agent'],
    ]);
    expect(rows[0]?.closesAt?.toISOString()).toBe('2026-12-05T07:59:00.000Z');
    expect(rows[0]?.verifiedAt).toEqual(now);
  });

  it('字段不对、已经截止、年份离谱的都不收', async () => {
    await expect(competitionsSave(deps(), '{', '备注', null)).rejects.toThrow(CommandError);
    await expect(competitionsSave(deps(), entry({ kind: 'game' }), '备注', null)).rejects.toThrow(
      'kind',
    );
    await expect(
      competitionsSave(deps(), entry({ submissionDeadline: null }), '备注', null),
    ).rejects.toThrow('至少要有一个');
    await expect(
      competitionsSave(deps(), entry({ submissionDeadline: '2026-11-20T00:00:00Z' }), '备注', null),
    ).rejects.toThrow('已经截止');
    await expect(
      competitionsSave(deps(), entry({ submissionDeadline: '2036-12-04T00:00:00Z' }), '备注', null),
    ).rejects.toThrow('超过两年');
    expect(await listOpenCompetitions(handle.db, now)).toEqual([]);
  });

  it('平台已经抓到的、已隐藏的不收；同名不同链接要明确说是替换', async () => {
    await saveCompetitions(handle.db, [polled], now, true);
    await expect(
      competitionsSave(
        deps(),
        entry({ name: polled.name, url: 'https://blog.example.com/santa' }),
        '备注',
        null,
      ),
    ).rejects.toThrow('程序从平台抓的');

    await competitionsSave(
      deps(),
      entry({ url: 'https://aggregator.example.com/kiroween' }),
      '聚合站',
      null,
    );
    await expect(competitionsSave(deps(), entry(), '官网', null)).rejects.toThrow('--replace');
    const [first] = (await listOpenCompetitions(handle.db, now)).filter(
      (row) => row.source === 'agent',
    );
    expect(await competitionsSave(deps(), entry(), '换成官网', first!.id)).toContain('已更新');
    expect(
      (await listOpenCompetitions(handle.db, now)).filter((row) => row.source === 'agent'),
    ).toMatchObject([{ id: first!.id, url: 'https://kiroween.example.com/' }]);

    await competitionsHide(deps(), first!.id, '主办方撤了');
    expect((await listOpenCompetitions(handle.db, now)).map((row) => row.source)).toEqual([
      'kaggle',
    ]);
    await expect(competitionsSave(deps(), entry(), '官网', null)).rejects.toThrow('已经被隐藏');
  });

  it('原页面打不开时要写明待复核的原因才收', async () => {
    const blocked = deps({ reach: async () => 'HTTP 403' });
    await expect(competitionsSave(blocked, entry(), '备注', null)).rejects.toThrow('打不开');
    expect(
      await competitionsSave(
        blocked,
        entry({ needsReview: '官网拦截程序访问，信息来自聚合站' }),
        '备注',
        null,
      ),
    ).toContain('待复核');
  });

  it('核对过的 7 天内不用再核对', async () => {
    await competitionsSave(deps(), entry(), '官网', null);
    expect(await competitionsDue(deps())).toContain('没有该核对的比赛');
    const later = new Date(now.getTime() + 8 * 86_400_000);
    expect(await competitionsDue(deps({ now: () => later }))).toContain('Kiroween 2026');
  });
});

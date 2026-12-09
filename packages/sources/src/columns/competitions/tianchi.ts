import type { Competition } from '@sheepfold/domain';
import { z } from 'zod';
import { httpGetText, type FetchContext } from '../../http';
import {
  beijingTime,
  cashPrize,
  finishCompetitions,
  readJson,
  type CompetitionDraft,
} from './shared';

const PAGE_SIZE = 10;
const MAX_PAGES = 10;
const listUrl = (page: number) =>
  `https://tianchi.aliyun.com/v3/proxy/competition/api/race/page?isActive=1&pageNum=${page}&pageSize=${PAGE_SIZE}`;

// 顺序照页面脚本，currency 字段是这里的下标
const CURRENCIES = ['CNY', 'USD', 'EUR', 'HKD'];
// raceListStatus：2 报名已结束、4 已结束
const CLOSED_STATUSES = [2, 4];

const Race = z.object({
  raceId: z.number(),
  name: z.string(),
  introduction: z.string().nullish(),
  isSeries: z.number().nullish(),
  raceListStatus: z.number().nullish(),
  raceStartTime: z.string().nullish(),
  raceEndTime: z.string().nullish(),
  signupEndTime: z.string().nullish(),
  bonus: z.number().nullish(),
  currency: z.number().nullish(),
  tagsList: z.array(z.object({ tagNameCn: z.string().nullish() })).nullish(),
});
type Race = z.infer<typeof Race>;

const ListResponse = z.object({
  data: z.object({
    total: z.number(),
    list: z.array(Race.extend({ trackList: z.array(Race).nullish() })),
  }),
});
type ListedRace = z.infer<typeof ListResponse>['data']['list'][number];

function toDrafts(list: ListedRace[]): CompetitionDraft[] {
  // 还在办的赛道在列表里也会单独出现一次，所以按 raceId 去重
  const races = new Map<number, Race>();
  for (const race of list.flatMap((row) => (row.isSeries ? (row.trackList ?? []) : [row]))) {
    if (!races.has(race.raceId)) races.set(race.raceId, race);
  }
  return [...races.values()]
    .filter((race) => !CLOSED_STATUSES.includes(race.raceListStatus ?? 0))
    .map((race) => ({
      externalId: String(race.raceId),
      name: race.name,
      url: `https://tianchi.aliyun.com/competition/entrance/${race.raceId}`,
      // 列表里只有主办方的 logo 图，没有名字
      organizer: null,
      topics: (race.tagsList ?? []).map((tag) => tag.tagNameCn),
      summary: race.introduction,
      prize: cashPrize(race.bonus ?? 0, CURRENCIES[race.currency ?? -1]),
      startsAt: beijingTime(race.raceStartTime),
      registrationDeadline: beijingTime(race.signupEndTime),
      submissionDeadline: beijingTime(race.raceEndTime),
    }));
}

export function parseTianchiCompetitions(body: string, now: Date): Competition[] {
  const { list } = readJson('天池', ListResponse, body).data;
  return finishCompetitions('tianchi', 'algorithm', toDrafts(list), now);
}

export async function fetchTianchiCompetitions(
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  const rows: ListedRace[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { list, total } = readJson(
      '天池',
      ListResponse,
      await httpGetText(listUrl(page), ctx),
    ).data;
    rows.push(...list);
    if (list.length === 0 || rows.length >= total) break;
  }
  return finishCompetitions('tianchi', 'algorithm', toDrafts(rows), now);
}

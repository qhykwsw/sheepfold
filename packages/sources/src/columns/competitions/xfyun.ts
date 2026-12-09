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

const SITE = 'https://challenge.xfyun.cn';
// 列表按运营排的 order 排序而不是按时间，翻页找不出还在办的，只能按状态筛：0 未开始、2 进行中
const OPEN_STATUSES = [0, 2];
const PAGE_SIZE = 50;
const MAX_PAGES = 5;
const listUrl = (status: number, page: number) =>
  `${SITE}/2020/ai-contest/api/contests/contests-list?status=${status}&curPage=${page}&pageSize=${PAGE_SIZE}`;

const NO_DATE = '1999-09-09';
/** 页面上到报名截止那天的 17:00 就不再显示"报名中" */
const REGISTRATION_CLOSES_AT = '17:00:00';
// 页面脚本里写死的按美元算奖金的比赛
const USD_CONTESTS = ['ai-general-2024', 'SMAIC'];

const text = z.string().nullish();
const Contest = z.object({
  contest_flag: z.string(),
  name_basic_problem: z.string(),
  desc_basic_problem: text,
  sponsorName_basic_problem: text,
  type_basic_problem: text,
  industry: text,
  bonus_basic_problem: text,
  registerBegin_basic_problem: text,
  registerEnd_basic_problem: text,
  prelimBegin_basic_problem: text,
  prelimEnd_basic_problem: text,
  semiFinalEnd_basic_problem: text,
  finalEnd_basic_problem: text,
  external_link: text,
});
type Contest = z.infer<typeof Contest>;

const ListResponse = z.object({
  data: z.object({ totalPages: z.number(), content: z.array(Contest) }),
});

const day = (value: string | null | undefined) => (value && value !== NO_DATE ? value : null);

function toDrafts(contests: Contest[]): CompetitionDraft[] {
  return (
    contests
      // 练手赛常年开放、没有奖金，不算比赛
      .filter((contest) => contest.type_basic_problem !== 'train')
      .map((contest) => {
        const lastDay = [
          day(contest.prelimEnd_basic_problem),
          day(contest.semiFinalEnd_basic_problem),
          day(contest.finalEnd_basic_problem),
        ]
          .filter((value) => value !== null)
          .sort()
          .at(-1);
        return {
          externalId: contest.contest_flag,
          name: contest.name_basic_problem,
          url:
            contest.external_link ||
            `${SITE}/topic/info?type=${encodeURIComponent(contest.contest_flag)}`,
          organizer: contest.sponsorName_basic_problem,
          topics: [contest.industry],
          summary: contest.desc_basic_problem,
          prize: cashPrize(
            Number(contest.bonus_basic_problem) * 10_000,
            USD_CONTESTS.includes(contest.contest_flag) ? 'USD' : 'CNY',
          ),
          startsAt: beijingTime(
            day(contest.registerBegin_basic_problem) ?? day(contest.prelimBegin_basic_problem),
          ),
          registrationDeadline: beijingTime(
            day(contest.registerEnd_basic_problem),
            REGISTRATION_CLOSES_AT,
          ),
          submissionDeadline: beijingTime(lastDay, '23:59:59'),
        };
      })
  );
}

export function parseXfyunCompetitions(body: string, now: Date): Competition[] {
  const { content } = readJson('讯飞开放平台', ListResponse, body).data;
  return finishCompetitions('xfyun', 'algorithm', toDrafts(content), now);
}

export async function fetchXfyunCompetitions(ctx: FetchContext, now: Date): Promise<Competition[]> {
  const contests: Contest[] = [];
  for (const status of OPEN_STATUSES) {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const body = await httpGetText(listUrl(status, page), ctx);
      const { content, totalPages } = readJson('讯飞开放平台', ListResponse, body).data;
      contests.push(...content);
      if (content.length === 0 || page >= totalPages) break;
    }
  }
  return finishCompetitions('xfyun', 'algorithm', toDrafts(contests), now);
}

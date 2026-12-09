import type { Competition } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpGetCookies, httpPostJsonText, type FetchContext } from '../../http';
import {
  cashPrize,
  finishCompetitions,
  instant,
  NO_PRIZE,
  readJson,
  type CompetitionDraft,
  type Prize,
} from './shared';

// 官方的 /api/v1/competitions/list 要登录，这里用比赛列表页自己调的内部接口
const PAGE_URL = 'https://www.kaggle.com/competitions';
const LIST_URL = 'https://www.kaggle.com/api/i/competitions.CompetitionService/ListCompetitions';
const PAGE_SIZE = 50;
const MAX_PAGES = 5;
const GETTING_STARTED_SEGMENT = 5;

const Row = z.object({
  competitionName: z.string(),
  title: z.string(),
  hostName: z.string().nullish(),
  dateEnabled: z.string().nullish(),
  deadline: z.string().nullish(),
  prohibitNewEntrantsExplicitDeadline: z.string().nullish(),
  competitionHostSegmentId: z.number().nullish(),
  reward: z.object({ id: z.string(), quantity: z.number().nullish() }).nullish(),
  categories: z
    .array(
      z.object({
        name: z.string(),
        displayName: z.string().nullish(),
        fullPath: z.string().nullish(),
      }),
    )
    .default([]),
});
type Row = z.infer<typeof Row>;

const ListResponse = z.object({
  competitions: z.array(Row).default([]),
  totalResults: z.number(),
  nextPageToken: z.string().nullish(),
});

function readPage(body: string) {
  const page = readJson('Kaggle', ListResponse, body);
  if (page.competitions.length === 0 && page.totalResults > 0) {
    throw new SourceFetchError('invalid', 'Kaggle 接口结构变了：有 totalResults 但没有比赛列表');
  }
  return page;
}

function rewardOf(reward: Row['reward']): Prize {
  if (!reward) return NO_PRIZE;
  if (reward.id === 'KNOWLEDGE' || reward.id === 'KUDOS') return NO_PRIZE;
  if (reward.id === 'SWAG') return { prize: '周边', prizeUsd: null };
  if (/^[A-Z]{3}$/.test(reward.id)) return cashPrize(reward.quantity ?? 0, reward.id);
  return { prize: reward.id.charAt(0) + reward.id.slice(1).toLowerCase(), prizeUsd: null };
}

function toDrafts(rows: Row[]): CompetitionDraft[] {
  return rows
    .filter((row) => row.competitionHostSegmentId !== GETTING_STARTED_SEGMENT)
    .map((row) => ({
      externalId: row.competitionName,
      name: row.title,
      url: `https://www.kaggle.com/competitions/${row.competitionName}`,
      organizer: row.hostName,
      // 评测指标也混在分类里（没有路径，或挂在 admin 下面），不算方向
      topics: row.categories
        .filter((category) => category.fullPath && !category.fullPath.startsWith('admin'))
        .map((category) => category.displayName ?? category.name),
      prize: rewardOf(row.reward),
      startsAt: instant(row.dateEnabled),
      registrationDeadline: instant(row.prohibitNewEntrantsExplicitDeadline),
      submissionDeadline: instant(row.deadline),
    }));
}

export function parseKaggleCompetitions(body: string, now: Date): Competition[] {
  return finishCompetitions('kaggle', 'algorithm', toDrafts(readPage(body).competitions), now);
}

export async function fetchKaggleCompetitions(
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  // 内部接口认匿名会话：先访问列表页拿 Cookie，再把其中的 XSRF-TOKEN 同时放进请求头
  const cookies = await httpGetCookies(PAGE_URL, ctx);
  const token = cookies.get('XSRF-TOKEN');
  if (!token) {
    throw new SourceFetchError('invalid', 'Kaggle 列表页没有给 XSRF-TOKEN，调不了列表接口');
  }
  const headers = {
    cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    'x-xsrf-token': token,
    accept: 'application/json',
  };
  const rows: Row[] = [];
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await httpPostJsonText(
      LIST_URL,
      ctx,
      {
        selector: { listOption: 'LIST_OPTION_ACTIVE', sortOption: 'SORT_OPTION_NEWEST' },
        pageSize: PAGE_SIZE,
        pageToken,
      },
      headers,
    );
    const { competitions, nextPageToken } = readPage(body);
    rows.push(...competitions);
    if (!nextPageToken) break;
    pageToken = nextPageToken;
  }
  return finishCompetitions('kaggle', 'algorithm', toDrafts(rows), now);
}

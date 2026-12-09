import type { Competition } from '@sheepfold/domain';
import { z } from 'zod';
import { httpGetText, type FetchContext } from '../../http';
import {
  cashPrize,
  finishCompetitions,
  instant,
  NO_PRIZE,
  readJson,
  type CompetitionDraft,
  type Prize,
} from './shared';

const SITE = 'https://www.datafountain.cn';
const PAGE_SIZE = 30;
const MAX_PAGES = 3;
/** 默认按开赛时间从新到旧排；按状态筛选（cmptStatus）要登录，只能自己滤 */
const listUrl = (page: number) => `${SITE}/api/competitions?page=${page}&per_page=${PAGE_SIZE}`;

const HOST_ROLE = 1;
const CASH_REWARD = 1;

const Row = z.object({
  id: z.number(),
  title: z.string(),
  subTitle: z.string().nullish(),
  startTime: z.string().nullish(),
  endTime: z.string().nullish(),
  state: z.string(),
  isOpenSignup: z.number().nullish(),
  isRedance: z.number().nullish(),
  reward: z.union([z.string(), z.number()]).nullish(),
  rewardType: z.number().nullish(),
  tags: z.array(z.object({ nameCn: z.string().nullish() })).nullish(),
  organizers: z
    .array(z.object({ name: z.string().nullish(), role: z.number().nullish() }))
    .nullish(),
});
type Row = z.infer<typeof Row>;

const ListResponse = z.object({ cmpt: z.object({ competitions: z.array(Row) }) });

const ended = (row: Row) => row.state === 'OUT_SERVICE';

function prizeOf(row: Row): Prize {
  if (row.reward === null || row.reward === undefined) return NO_PRIZE;
  if (row.rewardType === CASH_REWARD) return cashPrize(Number(row.reward), 'CNY');
  const text = String(row.reward).trim();
  return text ? { prize: text, prizeUsd: null } : NO_PRIZE;
}

function toDrafts(rows: Row[]): CompetitionDraft[] {
  return rows
    .filter((row) => !ended(row) && !row.isRedance && row.isOpenSignup !== 0)
    .map((row) => {
      const organizers = row.organizers ?? [];
      const hosts = organizers.filter((organizer) => organizer.role === HOST_ROLE);
      return {
        externalId: String(row.id),
        name: row.title,
        url: `${SITE}/competitions/${row.id}`,
        organizer: (hosts.length > 0 ? hosts : organizers)
          .map((organizer) => organizer.name?.trim())
          .filter(Boolean)
          .join('、'),
        topics: (row.tags ?? []).map((tag) => tag.nameCn),
        summary: row.subTitle,
        prize: prizeOf(row),
        startsAt: instant(row.startTime),
        registrationDeadline: null,
        submissionDeadline: instant(row.endTime),
      };
    });
}

export function parseDatafountainCompetitions(body: string, now: Date): Competition[] {
  const { competitions } = readJson('DataFountain', ListResponse, body).cmpt;
  return finishCompetitions('datafountain', 'algorithm', toDrafts(competitions), now);
}

export async function fetchDatafountainCompetitions(
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  const rows: Row[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { competitions } = readJson(
      'DataFountain',
      ListResponse,
      await httpGetText(listUrl(page), ctx),
    ).cmpt;
    rows.push(...competitions);
    if (competitions.length < PAGE_SIZE || competitions.some(ended)) break;
  }
  return finishCompetitions('datafountain', 'algorithm', toDrafts(rows), now);
}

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

const PAGE_SIZE = 20;
const MAX_PAGES = 5;
// active=1 不是筛选，只是把还开着的排在前面，后面跟着几百条已结束的
const listUrl = (page: number) =>
  `https://api.zindi.world/v1/competitions?page=${page}&per_page=${PAGE_SIZE}&active=1`;

const Row = z.object({
  id: z.string(),
  title: z.string(),
  organization: z.string().nullish(),
  start_time: z.string().nullish(),
  end_time: z.string().nullish(),
  entries_close_at: z.string().nullish(),
  reward: z.string().nullish(),
  reward_type: z.string().nullish(),
  open: z.boolean(),
  secret_code_required: z.boolean().nullish(),
  is_access_restricted: z.boolean().nullish(),
});
type Row = z.infer<typeof Row>;

const ListResponse = z.object({ data: z.array(Row) });

function prizeOf(row: Row): Prize {
  const reward = row.reward?.trim();
  if (!reward || row.reward_type !== 'prize') return NO_PRIZE;
  const match = reward.match(/(\d[\d\s,.]*?)\s*([A-Z]{3})$/);
  if (!match) return { prize: reward, prizeUsd: null };
  return cashPrize(Number(match[1]!.replace(/[\s,]/g, '')), match[2]);
}

function toDrafts(rows: Row[]): CompetitionDraft[] {
  return rows
    .filter((row) => row.open && !row.secret_code_required && !row.is_access_restricted)
    .map((row) => ({
      externalId: row.id,
      name: row.title,
      url: `https://zindi.world/competitions/${row.id}`,
      organizer: row.organization,
      prize: prizeOf(row),
      startsAt: instant(row.start_time),
      registrationDeadline: instant(row.entries_close_at),
      submissionDeadline: instant(row.end_time),
    }));
}

export function parseZindiCompetitions(body: string, now: Date): Competition[] {
  return finishCompetitions(
    'zindi',
    'algorithm',
    toDrafts(readJson('Zindi', ListResponse, body).data),
    now,
  );
}

export async function fetchZindiCompetitions(ctx: FetchContext, now: Date): Promise<Competition[]> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = readJson('Zindi', ListResponse, await httpGetText(listUrl(page), ctx));
    rows.push(...data);
    if (data.length < PAGE_SIZE || data.some((row) => !row.open)) break;
  }
  return finishCompetitions('zindi', 'algorithm', toDrafts(rows), now);
}

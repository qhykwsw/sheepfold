import type { Competition } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpGetText, type FetchContext } from '../../http';
import {
  cashPrize,
  finishCompetitions,
  NO_PRIZE,
  plainText,
  readJson,
  type CompetitionDraft,
  type Prize,
} from './shared';

// 接口每页最多给这么多
const PAGE_SIZE = 40;
const MAX_PAGES = 10;
const listUrl = (page: number) =>
  `https://devpost.com/api/hackathons?status[]=open&status[]=upcoming&themes[]=${encodeURIComponent('Machine Learning/AI')}&per_page=${PAGE_SIZE}&page=${page}`;

const Hackathon = z.object({
  id: z.number(),
  title: z.string(),
  url: z.string(),
  organization_name: z.string().nullish(),
  submission_period_dates: z.string(),
  prize_amount: z.string().nullish(),
  prizes_counts: z.object({ cash: z.number(), other: z.number() }).nullish(),
  themes: z.array(z.object({ name: z.string() })).default([]),
  invite_only: z.boolean().nullish(),
});
type Hackathon = z.infer<typeof Hackathon>;

const ListResponse = z.object({
  hackathons: z.array(Hackathon),
  meta: z.object({ total_count: z.number() }),
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PERIOD =
  /^([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?(?: - (?:([A-Z][a-z]{2}) )?(\d{1,2}), (\d{4}))?$/;
// 接口只给日期、不说时区，一律按美国太平洋时间记，和主办方实际的截止时刻可能差几个小时
const TIME_ZONE = 'America/Los_Angeles';

function zonedTime(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(wall));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  // 把 wall 当成 UTC 时刻，看那一刻时区里的钟面是几点，两者的差就是偏移
  const shown = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
  );
  return new Date(wall - (shown - wall));
}

function periodOf(text: string): { startsAt: Date; endsAt: Date } | null {
  const match = text.trim().match(PERIOD);
  if (!match) return null;
  const [, startMonth, startDay, startYear, endMonth, endDay, endYear] = match;
  const fromMonth = MONTHS.indexOf(startMonth!) + 1;
  const toMonth = endMonth ? MONTHS.indexOf(endMonth) + 1 : fromMonth;
  const year = Number(startYear ?? endYear);
  if (!year || fromMonth === 0 || toMonth === 0) return null;
  return {
    startsAt: zonedTime(TIME_ZONE, year, fromMonth, Number(startDay), 0, 0),
    endsAt: zonedTime(
      TIME_ZONE,
      Number(endYear ?? year),
      toMonth,
      Number(endDay ?? startDay),
      23,
      59,
    ),
  };
}

const PRIZE_CURRENCIES: Record<string, string> = {
  $: 'USD',
  $CAD: 'CAD',
  '€': 'EUR',
  '£': 'GBP',
  '₹': 'INR',
};

function prizeOf(hackathon: Hackathon): Prize {
  const text = plainText(hackathon.prize_amount);
  const match = text.match(/^(\D*?)\s*([\d,]+(?:\.\d+)?)$/);
  const amount = match ? Number(match[2]!.replaceAll(',', '')) : 0;
  if (!(amount > 0)) {
    return hackathon.prizes_counts?.other ? { prize: '非现金奖品', prizeUsd: null } : NO_PRIZE;
  }
  const currency = PRIZE_CURRENCIES[match![1]!];
  return currency ? cashPrize(amount, currency) : { prize: text, prizeUsd: null };
}

function toDrafts(hackathons: Hackathon[]): CompetitionDraft[] {
  return hackathons
    .filter((hackathon) => !hackathon.invite_only)
    .map((hackathon) => {
      const period = periodOf(hackathon.submission_period_dates);
      if (!period) {
        throw new SourceFetchError(
          'invalid',
          `Devpost 接口结构变了：读不懂起止日期 "${hackathon.submission_period_dates}"`,
        );
      }
      return {
        externalId: String(hackathon.id),
        name: hackathon.title,
        url: hackathon.url,
        organizer: hackathon.organization_name,
        topics: hackathon.themes.map((theme) => theme.name),
        prize: prizeOf(hackathon),
        startsAt: period.startsAt,
        registrationDeadline: null,
        submissionDeadline: period.endsAt,
      };
    });
}

export function parseDevpostCompetitions(body: string, now: Date): Competition[] {
  const { hackathons } = readJson('Devpost', ListResponse, body);
  return finishCompetitions('devpost', 'hackathon', toDrafts(hackathons), now);
}

export async function fetchDevpostCompetitions(
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  const rows: Hackathon[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { hackathons, meta } = readJson(
      'Devpost',
      ListResponse,
      await httpGetText(listUrl(page), ctx),
    );
    rows.push(...hackathons);
    if (hackathons.length === 0 || rows.length >= meta.total_count) break;
  }
  return finishCompetitions('devpost', 'hackathon', toDrafts(rows), now);
}

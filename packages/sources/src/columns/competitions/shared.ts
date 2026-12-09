import {
  COMPETITION_PLATFORM_LABELS,
  competitionClosesAt,
  type Competition,
  type CompetitionKind,
  type CompetitionPlatform,
} from '@sheepfold/domain';
import { load } from 'cheerio';
import type { z } from 'zod';
import { SourceFetchError } from '../../errors';

// 写死的近似值，只用来排"奖金最高"，不用于展示
const USD_PER_UNIT: Record<string, number> = {
  USD: 1,
  CNY: 1 / 7.2,
  EUR: 1.08,
  GBP: 1.27,
  CHF: 1.13,
  CAD: 0.72,
  HKD: 0.128,
  ZAR: 0.055,
  INR: 0.012,
};
const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CNY: '¥',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  HKD: 'HK$',
  INR: '₹',
};

export interface Prize {
  prize: string | null;
  prizeUsd: number | null;
}
export const NO_PRIZE: Prize = { prize: null, prizeUsd: null };

export function cashPrize(amount: number, currency: string | undefined): Prize {
  if (!Number.isFinite(amount) || amount <= 0) return NO_PRIZE;
  const figure = Math.round(amount).toLocaleString('en-US');
  const symbol = currency ? CURRENCY_SYMBOLS[currency] : undefined;
  const rate = currency ? USD_PER_UNIT[currency] : undefined;
  return {
    prize: symbol ? `${symbol}${figure}` : currency ? `${figure} ${currency}` : figure,
    prizeUsd: rate ? Math.round(amount * rate) : null,
  };
}

export function instant(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function beijingTime(value: string | null | undefined, timeOfDay = '00:00:00') {
  const match = value?.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?$/);
  return match ? instant(`${match[1]}T${match[2] ?? timeOfDay}+08:00`) : null;
}

export function plainText(html: string | null | undefined): string {
  return html ? load(html).text().replace(/\s+/g, ' ').trim() : '';
}

export function readJson<T extends z.ZodType>(label: string, schema: T, body: string): z.infer<T> {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new SourceFetchError('parse', `${label} 接口返回的不是 JSON：${body.slice(0, 100)}`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `${label} 接口结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data;
}

export interface CompetitionDraft {
  externalId: string;
  name: string;
  url: string;
  organizer?: string | null | undefined;
  topics?: (string | null | undefined)[];
  summary?: string | null | undefined;
  prize?: Prize;
  startsAt: Date | null;
  registrationDeadline: Date | null;
  submissionDeadline: Date | null;
}

const TOPIC_LIMIT = 6;
const TOPIC_MAX_LENGTH = 30;
const SUMMARY_MAX_LENGTH = 100;
const YEAR_MS = 365 * 24 * 3600_000;

// 天池的标签名里有零宽字符
function cleanTopics(values: (string | null | undefined)[]): string[] {
  const topics = values
    .map((value) => (value ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').trim())
    .filter((topic) => topic && topic.length <= TOPIC_MAX_LENGTH);
  return [...new Set(topics)].slice(0, TOPIC_LIMIT);
}

function summarize(value: string | null | undefined): string | null {
  const chars = [...plainText(value)];
  if (chars.length === 0) return null;
  return chars.length > SUMMARY_MAX_LENGTH
    ? `${chars.slice(0, SUMMARY_MAX_LENGTH).join('')}…`
    : chars.join('');
}

export function finishCompetitions(
  platform: CompetitionPlatform,
  kind: CompetitionKind,
  drafts: CompetitionDraft[],
  now: Date,
): Competition[] {
  return drafts
    .map((draft) => ({
      source: platform,
      externalId: draft.externalId,
      name: draft.name.trim(),
      kind,
      organizer: draft.organizer?.trim() || null,
      platform: COMPETITION_PLATFORM_LABELS[platform],
      url: draft.url,
      topics: cleanTopics(draft.topics ?? []),
      summaryZh: summarize(draft.summary),
      ...(draft.prize ?? NO_PRIZE),
      startsAt: draft.startsAt,
      registrationDeadline: draft.registrationDeadline,
      submissionDeadline: draft.submissionDeadline,
      restrictions: null,
      needsReview: null,
    }))
    .filter((competition) => {
      const closesAt = competitionClosesAt(competition);
      if (!closesAt || closesAt <= now) return false;
      const { prize, startsAt, submissionDeadline } = competition;
      const perpetual =
        prize === null &&
        startsAt !== null &&
        submissionDeadline !== null &&
        submissionDeadline.getTime() - startsAt.getTime() > YEAR_MS;
      return !perpetual;
    });
}

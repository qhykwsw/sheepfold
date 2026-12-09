import { xHandleOf } from './entity';
import type { SourceTier, SourceType } from './source';

export const EVENT_WINDOW_HOURS = 72;
export const SAME_EVENT_SIMILARITY = 0.97;
export const CANDIDATE_EVENT_SIMILARITY = 0.65;
export const MIN_EVENT_IMPORTANCE = 40;

const OFFICIAL_SOURCE_TYPES: readonly SourceType[] = [
  'official',
  'government',
  'financial',
  'report',
];

export function isOfficialRelease(
  sourceType: SourceType,
  url: string,
  officialXHandles: ReadonlySet<string>,
  fromOrganization = false,
): boolean {
  if (fromOrganization || OFFICIAL_SOURCE_TYPES.includes(sourceType)) return true;
  const handle = xHandleOf(url);
  return handle ? officialXHandles.has(handle) : false;
}

export function reportTime(publishedAt: Date | null, discoveredAt: Date): Date {
  if (!publishedAt) return discoveredAt;
  // 只有日期的时间会被解析成 UTC 零点或北京时间零点（UTC 16:00）
  const dateOnly =
    [0, 16].includes(publishedAt.getUTCHours()) &&
    publishedAt.getUTCMinutes() === 0 &&
    publishedAt.getUTCSeconds() === 0;
  return dateOnly ? discoveredAt : publishedAt;
}

export const BUZZ_WEIGHTS: Record<SourceType, number> = {
  hotlist: 5,
  media: 3,
  kol: 3,
  social: 2,
  official: 2,
  government: 2,
  report: 2,
  open_source: 2,
  financial: 1,
  research: 1,
};

export const BUZZ_HALF_LIFE_HOURS = 24;

export const HOTSPOT_WINDOW_HOURS = 48;
export const HOTSPOT_MIN_SOURCES = 2;

const TIER_WEIGHT: Record<SourceTier, number> = { S: 1, A: 0.9, B: 0.8, C: 0.6 };

export function briefScore(importance: number, bestTier: SourceTier, buzz: number): number {
  return importance * TIER_WEIGHT[bestTier] + 2 * Math.min(buzz, 30);
}

export interface EventMember {
  itemId: number;
  sourceId: number;
  titleZh: string;
  summaryZh: string | null;
  importance: number;
  domains: readonly string[];
  tier: SourceTier;
  reportAt: Date;
  isOfficial: boolean;
}

export interface EventSummary {
  titleZh: string;
  summaryZh: string | null;
  domains: string[];
  importance: number;
  bestTier: SourceTier;
  firstReportItemId: number;
  firstReportedAt: Date;
  officialItemId: number | null;
  officialAt: Date | null;
  itemCount: number;
  sourceCount: number;
  lastItemAt: Date;
}

const TIER_ORDER: readonly SourceTier[] = ['S', 'A', 'B', 'C'];

export function summarizeEvent(members: readonly EventMember[]): EventSummary {
  if (members.length === 0) throw new Error('事件至少要有一个条目');
  const byTime = [...members].sort((a, b) => a.reportAt.getTime() - b.reportAt.getTime());
  const first = byTime[0]!;
  const official = byTime.find((m) => m.isOfficial) ?? null;
  const representative = official ?? [...byTime].sort((a, b) => b.importance - a.importance)[0]!;
  return {
    titleZh: representative.titleZh,
    summaryZh: representative.summaryZh,
    domains: [...new Set(members.flatMap((m) => m.domains))].sort(),
    importance: Math.max(...members.map((m) => m.importance)),
    bestTier: TIER_ORDER.find((tier) => members.some((m) => m.tier === tier)) ?? 'C',
    firstReportItemId: first.itemId,
    firstReportedAt: first.reportAt,
    officialItemId: official?.itemId ?? null,
    officialAt: official?.reportAt ?? null,
    itemCount: members.length,
    sourceCount: new Set(members.map((m) => m.sourceId)).size,
    lastItemAt: byTime.at(-1)!.reportAt,
  };
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function shanghaiDay(at: Date): string {
  return DAY_FORMAT.format(at);
}

export function dayRange(day: string): { from: Date; to: Date } {
  const from = new Date(`${day}T00:00:00+08:00`);
  if (Number.isNaN(from.getTime())) throw new Error(`日期格式不对：${day}`);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}

export function shiftDay(day: string, offset: number): string {
  return shanghaiDay(new Date(dayRange(day).from.getTime() + offset * 86_400_000));
}

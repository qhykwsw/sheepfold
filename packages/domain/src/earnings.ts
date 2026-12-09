import { z } from 'zod';
import type { EntityConfig } from './entity';

export const EARNINGS_MARKETS = ['us', 'hk', 'cn'] as const;
export type EarningsMarket = (typeof EARNINGS_MARKETS)[number];

export const EARNINGS_MARKET_LABELS: Record<EarningsMarket, string> = {
  us: '美股',
  hk: '港股',
  cn: 'A 股',
};

export const EARNINGS_WINDOW_DAYS = 365;

export interface EarningsListing {
  market: EarningsMarket;
  company: string;
  name: string;
  code: string;
  orgId?: string;
  ticker?: string;
  domain: string;
  segment?: string;
}

export function earningsListings(
  entities: readonly (Pick<EntityConfig, 'slug' | 'name' | 'accounts' | 'earningsSegment'> & {
    domain: string;
  })[],
): EarningsListing[] {
  return entities.flatMap((entity) => {
    const { sec, us, hk, cn } = entity.accounts;
    const base = {
      company: entity.slug,
      name: entity.name,
      domain: entity.domain,
      ...(entity.earningsSegment ? { segment: entity.earningsSegment } : {}),
    };
    return [
      ...(sec
        ? [{ ...base, market: 'us' as const, code: sec, ...(us ? { ticker: us } : {}) }]
        : []),
      ...(hk ? [{ ...base, market: 'hk' as const, code: hk }] : []),
      ...(cn ? [{ ...base, market: 'cn' as const, code: cn.code, orgId: cn.orgId }] : []),
    ];
  });
}

export interface EarningsFiling {
  market: EarningsMarket;
  title: string;
  url: string;
  disclosedAt: Date;
  text: string;
}

export interface EarningsDocument {
  market: EarningsMarket;
  title: string;
  url: string;
  disclosedAt: string;
}

export const AMOUNT_UNITS = {
  one: 1,
  thousand: 1e3,
  wan: 1e4,
  million: 1e6,
  yi: 1e8,
  billion: 1e9,
} as const;
export type AmountUnit = keyof typeof AMOUNT_UNITS;

const digits = z.string().regex(/^\d[\d,]*(\.\d+)?$/);

const ExtractedFigure = z.object({
  amount: digits,
  unit: z.enum(Object.keys(AMOUNT_UNITS) as [AmountUnit, ...AmountUnit[]]),
  negative: z.boolean().default(false),
  previous: digits.nullish(),
  previousNegative: z.boolean().default(false),
  yoy: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .nullish(),
  yoyNegative: z.boolean().default(false),
});
type ExtractedFigure = z.infer<typeof ExtractedFigure>;

export const ExtractedEarnings = z.object({
  isEarningsReport: z.boolean(),
  periodEnd: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  periodLabel: z.string().nullish(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullish(),
  // 模型有时把找不到的项写成字段全为 null 的对象：格式不对的一项当成没有，不让整份作废
  revenue: ExtractedFigure.nullish().catch(null),
  netIncome: ExtractedFigure.nullish().catch(null),
  segmentRevenue: ExtractedFigure.extend({ label: z.string().min(1) })
    .nullish()
    .catch(null),
  summaryZh: z
    .string()
    .nullish()
    .transform((value) => value ?? ''),
  keyPoints: z
    .array(z.string())
    .nullish()
    .transform((points) => (points ?? []).filter((point) => point.trim()).slice(0, 6)),
});
export type ExtractedEarnings = z.infer<typeof ExtractedEarnings>;

export interface EarningsFigure {
  value: number;
  previous: number | null;
  yoy: number | null;
}

export interface EarningsFacts {
  periodEnd: string;
  periodLabel: string;
  currency: string | null;
  revenue: EarningsFigure | null;
  netIncome: EarningsFigure | null;
  segmentRevenue: (EarningsFigure & { label: string }) | null;
  summaryZh: string;
  keyPoints: string[];
}

const plain = (text: string) => text.replaceAll(',', '').replaceAll('，', '');

function appears(amount: string, source: string): boolean {
  const escaped = plain(amount).replace('.', '\\.');
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d]|\\.\\d)`).test(source);
}

function verifyFigure(
  figure: ExtractedFigure | null | undefined,
  source: string,
): EarningsFigure | null {
  if (!figure || !appears(figure.amount, source)) return null;
  const factor = AMOUNT_UNITS[figure.unit];
  const value = Number(plain(figure.amount)) * factor * (figure.negative ? -1 : 1);
  const previous =
    figure.previous && appears(figure.previous, source)
      ? Number(plain(figure.previous)) * factor * (figure.previousNegative ? -1 : 1)
      : null;
  return { value, previous, yoy: yearOverYear(value, previous, figure, source) };
}

const MIN_PRECISE_DIGITS = 4;
const significantDigits = (amount: string) =>
  plain(amount).replace('.', '').replace(/^0+/, '').length;

// 原文写明的同比是按精确数算的；四舍五入过的金额自己算会差零点几个百分点，和原文对不上
function yearOverYear(
  value: number,
  previous: number | null,
  figure: ExtractedFigure,
  source: string,
): number | null {
  if (value < 0 || (previous !== null && previous <= 0)) return null;
  const stated =
    figure.yoy && new RegExp(`(?<![\\d.])${figure.yoy.replace('.', '\\.')}\\s*[%％]`).test(source)
      ? Number(figure.yoy)
      : null;
  if (stated !== null) {
    // 有上年同期的数就看两个数谁大，比模型标的方向可靠
    const down = previous !== null ? value < previous : figure.yoyNegative;
    return down ? -stated : stated;
  }
  if (previous === null || !figure.previous) return null;
  const precise =
    significantDigits(figure.amount) >= MIN_PRECISE_DIGITS &&
    significantDigits(figure.previous) >= MIN_PRECISE_DIGITS;
  return precise ? ((value - previous) / previous) * 100 : null;
}

export function verifyEarnings(
  extracted: ExtractedEarnings,
  text: string,
  disclosedAt: Date,
): EarningsFacts | null {
  if (!extracted.isEarningsReport || !extracted.periodEnd || !extracted.periodLabel) return null;
  const end = new Date(`${extracted.periodEnd}T00:00:00Z`).getTime();
  const gap = disclosedAt.getTime() - end;
  if (Number.isNaN(end) || gap < 0 || gap > 366 * 86_400_000) return null;
  const source = plain(text);
  const segment = verifyFigure(extracted.segmentRevenue, source);
  return {
    periodEnd: extracted.periodEnd,
    periodLabel: extracted.periodLabel.trim(),
    currency: extracted.currency ?? null,
    revenue: verifyFigure(extracted.revenue, source),
    netIncome: verifyFigure(extracted.netIncome, source),
    segmentRevenue:
      segment && extracted.segmentRevenue
        ? { ...segment, label: extracted.segmentRevenue.label }
        : null,
    summaryZh: extracted.summaryZh.trim(),
    keyPoints: extracted.keyPoints.map((point) => point.trim()),
  };
}

const CURRENCY_NAMES: Record<string, string> = {
  CNY: '元',
  USD: '美元',
  HKD: '港元',
  JPY: '日元',
  EUR: '欧元',
};

export function formatAmount(value: number, currency: string | null): string {
  const name = currency ? (CURRENCY_NAMES[currency] ?? ` ${currency}`) : '';
  const size = Math.abs(value);
  const [scaled, unit] =
    size >= 1e12 ? [value / 1e12, '万亿'] : size >= 1e8 ? [value / 1e8, '亿'] : [value / 1e4, '万'];
  const places = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
  const text = scaled.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: places,
  });
  return `${text.replace('-', '−')} ${unit}${name}`;
}

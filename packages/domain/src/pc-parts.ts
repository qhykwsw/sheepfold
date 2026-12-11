import { z } from 'zod';
import { shanghaiDay, shiftDay } from './event';

export const PC_PART_CATEGORIES = ['cpu', 'gpu', 'memory', 'ssd', 'hdd'] as const;
export type PcPartCategory = (typeof PC_PART_CATEGORIES)[number];

export const PC_PART_CATEGORY_LABELS: Record<PcPartCategory, string> = {
  cpu: 'CPU',
  gpu: '显卡',
  memory: '内存',
  ssd: '固态硬盘',
  hdd: '机械硬盘',
};

export const PC_PART_MODEL_RULES: Record<PcPartCategory, string> = {
  cpu: '按处理器型号，只算盒装，如 锐龙7 9800X3D',
  gpu: '按显卡芯片和显存，同芯片不同显存分开记，如 RTX 5060 Ti 16GB',
  memory: '按规格（代数、频率、容量和条数），不分品牌，如 DDR5 6000 32G（16G×2）',
  ssd: '按产品和容量，如 三星 990 PRO 2TB',
  hdd: '按产品和容量，如 西数红盘 Plus 8TB',
};

export const PC_PART_TIERS = ['entry', 'mainstream', 'high_end'] as const;
export type PcPartTier = (typeof PC_PART_TIERS)[number];

export const PC_PART_TIER_LABELS: Record<PcPartTier, string> = {
  entry: '入门',
  mainstream: '主流',
  high_end: '高端',
};

export const PC_PART_PLATFORMS = ['jd'] as const;
export type PcPartPlatform = (typeof PC_PART_PLATFORMS)[number];

export const PC_PART_PLATFORM_LABELS: Record<PcPartPlatform, string> = {
  jd: '京东',
};

export const PC_PART_MODEL_STATUSES = ['active', 'retired'] as const;
export type PcPartModelStatus = (typeof PC_PART_MODEL_STATUSES)[number];

export const PC_PART_LISTING_STATUSES = ['active', 'removed'] as const;
export type PcPartListingStatus = (typeof PC_PART_LISTING_STATUSES)[number];

export const PC_PART_REQUEST_KINDS = ['search', 'track'] as const;
export type PcPartRequestKind = (typeof PC_PART_REQUEST_KINDS)[number];

export const PC_PART_REQUEST_STATUSES = ['pending', 'done', 'failed'] as const;
export type PcPartRequestStatus = (typeof PC_PART_REQUEST_STATUSES)[number];

export const PC_PART_PLATFORM_STATES = ['ok', 'login_required', 'blocked', 'paused'] as const;
export type PcPartPlatformState = (typeof PC_PART_PLATFORM_STATES)[number];

export const PC_PART_MODEL_LIMIT = 60;
export const PC_PART_LISTINGS_PER_PLATFORM = 1;
export const PC_PART_STALE_DAYS = 3;
// 购物党插件每次给的正好是近一年每天的价
export const PC_PART_DETAIL_DAYS = 365;
export const PC_PART_BOARD_DAYS = 180;

export const PC_PART_SESSION_REQUEST_LIMIT = 3;
export const PC_PART_PENDING_REQUEST_LIMIT = 10;
export const PC_PART_DAILY_PAGE_LIMIT =
  PC_PART_MODEL_LIMIT * PC_PART_LISTINGS_PER_PLATFORM + PC_PART_PENDING_REQUEST_LIMIT;
export const PC_PART_BLOCK_PAUSE_HOURS = 4;
export const PC_PART_TICK_MINUTES = 5;

const MINUTE_MS = 60_000;

// 按种子算的伪随机数，每天、每场不同又不用存；FNV-1a 后面的收尾混合（murmur3 的 fmix32）不能省：没有它，只差最后一个字的种子算出来几乎一样
function seeded(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 2 ** 32;
}

export const PC_PART_BROWSE_SLOTS = [
  { from: 9 * 60, to: 11 * 60 },
  { from: 12 * 60, to: 14 * 60 },
  { from: 15 * 60, to: 18 * 60 },
  { from: 19 * 60 + 30, to: 22 * 60 },
] as const;
export const PC_PART_BROWSE_PAGES = 18;
export const PC_PART_BROWSE_MINUTES = 45;
export const PC_PART_REPEAT_BLOCK_HOURS = 24;
// 京东搜索搜得太勤会提示「访问频繁导致无法搜索」（界限是推测）
export const PC_PART_SESSION_SEARCH_LIMIT = 1;
export const PC_PART_FIND_PICKS = 3;

export const PC_PART_STOP_REASONS = [
  'captcha',
  'rate_limited',
  'unknown_page',
  'warned',
  'logged_out',
  'infra',
] as const;
export type PcPartStopReason = (typeof PC_PART_STOP_REASONS)[number];

export const PC_PART_STOP_LABELS: Record<PcPartStopReason, string> = {
  captcha: '要求验证',
  rate_limited: '访问频繁',
  unknown_page: '认不出的页面',
  warned: '账号被警告',
  logged_out: '要求登录',
  infra: '本机故障',
};

const PAUSED_REASONS = {
  login_required: '登录态失效，等人重新登录后在后台点恢复采集',
  paused: '暂停中：短时间里被拦了两次或账号被警告，等人在后台点恢复采集',
} as const;

export function pcPartStopState(
  reason: PcPartStopReason,
  lastBlockedAt: Date | null,
  now: Date,
): Exclude<PcPartPlatformState, 'ok'> | null {
  if (reason === 'infra') return null;
  if (reason === 'logged_out') return 'login_required';
  if (reason === 'warned') return 'paused';
  const repeat =
    lastBlockedAt !== null &&
    now.getTime() - lastBlockedAt.getTime() < PC_PART_REPEAT_BLOCK_HOURS * 3_600_000;
  return repeat ? 'paused' : 'blocked';
}

// 离时段结束至少留一个 PC_PART_TICK_MINUTES：agent-runner 每隔这么久看一次，一定赶得上
export function pcPartBrowseStarts(day: string): Date[] {
  const midnight = new Date(`${day}T00:00:00+08:00`).getTime();
  return PC_PART_BROWSE_SLOTS.map((slot, index) => {
    const span = slot.to - slot.from - PC_PART_TICK_MINUTES;
    const minutes = slot.from + seeded(`${day}:browse:${index}`) * span;
    return new Date(midnight + Math.floor(minutes) * MINUTE_MS);
  });
}

export interface PcPartBrowseInput {
  now: Date;
  state: PcPartPlatformState;
  attemptedAt: Date | null;
  sessionStartedAt: Date | null;
  sessionUntil: Date | null;
  due: number;
  requests: number;
  pagesToday: number;
  manual?: { limit?: number };
}

export type PcPartBrowseDecision =
  | { action: 'idle'; reason: string; nextAt?: Date }
  | {
      action: 'start';
      manual: boolean;
      until: Date;
      pages: number;
      requests: number;
    };

export function decidePcPartBrowse(input: PcPartBrowseInput): PcPartBrowseDecision {
  const { now } = input;
  if (input.state === 'login_required' || input.state === 'paused') {
    return { action: 'idle', reason: PAUSED_REASONS[input.state] };
  }
  if (input.sessionUntil && input.sessionUntil > now) {
    return { action: 'idle', reason: '上一场还没结束' };
  }
  const resumeAt =
    input.state === 'blocked' && input.attemptedAt
      ? new Date(input.attemptedAt.getTime() + PC_PART_BLOCK_PAUSE_HOURS * 3_600_000)
      : null;
  if (resumeAt && resumeAt > now) {
    return {
      action: 'idle',
      reason: `被拦后停 ${PC_PART_BLOCK_PAUSE_HOURS} 小时`,
      nextAt: resumeAt,
    };
  }
  const room = Math.max(0, PC_PART_DAILY_PAGE_LIMIT - input.pagesToday);
  const limit = Math.min(input.manual?.limit ?? PC_PART_BROWSE_PAGES, PC_PART_BROWSE_PAGES, room);
  const requests = Math.min(input.requests, PC_PART_SESSION_REQUEST_LIMIT, limit);
  if (limit === 0) return { action: 'idle', reason: `今天开满 ${PC_PART_DAILY_PAGE_LIMIT} 页了` };
  if (input.due + requests === 0) return { action: 'idle', reason: '今天要看的商品都看过了' };
  const start = {
    action: 'start' as const,
    until: new Date(now.getTime() + PC_PART_BROWSE_MINUTES * MINUTE_MS),
    pages: limit,
    requests,
  };
  if (input.manual) return { ...start, manual: true };

  const day = shanghaiDay(now);
  const midnight = new Date(`${day}T00:00:00+08:00`).getTime();
  const last = input.sessionStartedAt?.getTime() ?? 0;
  const starts = pcPartBrowseStarts(day);
  const next = PC_PART_BROWSE_SLOTS.findIndex(
    (slot) =>
      midnight + slot.from * MINUTE_MS > last && midnight + slot.to * MINUTE_MS > now.getTime(),
  );
  if (next < 0) return { action: 'idle', reason: '今天的场次都开过了' };
  const at = starts[next]!;
  if (now < at) {
    return {
      action: 'idle',
      reason: next === 0 ? '还没到今天第一场的时刻' : '还没到下一场的时刻',
      nextAt: at,
    };
  }
  return { ...start, manual: false };
}

export const PC_PART_COMPARE_DAYS = 180;

export const PC_PART_PROMOS = [
  { label: '618', from: '06-01', to: '06-18' },
  { label: '双11', from: '10-20', to: '11-11' },
] as const;

export interface PcPartPriceStats {
  highest: PcPartDayPrice;
  lowest: PcPartDayPrice;
  belowShare: number | null;
  promos: { label: string; day: string; price: number }[];
}

export function pcPartPriceStats(
  series: PcPartDayPrice[],
  current: PcPartDayPrice | null,
): PcPartPriceStats | null {
  if (series.length < 2) return null;
  let highest = series[0]!;
  let lowest = series[0]!;
  for (const point of series) {
    if (point.price >= highest.price) highest = point;
    if (point.price <= lowest.price) lowest = point;
  }
  let belowShare: number | null = null;
  if (current) {
    const since = shiftDay(current.day, -PC_PART_COMPARE_DAYS);
    const window = series.filter((point) => point.day > since && point.day <= current.day);
    if (window.length > 0) {
      belowShare = window.filter((point) => point.price > current.price).length / window.length;
    }
  }
  const promos: PcPartPriceStats['promos'] = [];
  const firstYear = Number(series[0]!.day.slice(0, 4));
  const lastYear = Number(series.at(-1)!.day.slice(0, 4));
  for (const promo of PC_PART_PROMOS) {
    for (let year = lastYear; year >= firstYear; year--) {
      const from = `${year}-${promo.from}`;
      const to = `${year}-${promo.to}`;
      const days = series.filter((point) => point.day >= from && point.day <= to);
      if (days.length === 0) continue;
      const best = days.reduce((a, b) => (b.price < a.price ? b : a));
      promos.push({ label: promo.label, day: best.day, price: best.price });
      break;
    }
  }
  return { highest, lowest, belowShare, promos };
}

export const PcPartModelInput = z.object({
  category: z.enum(PC_PART_CATEGORIES),
  name: z.string().trim().min(2).max(60),
  tier: z.enum(PC_PART_TIERS),
  aliases: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
  releasedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
});
export type PcPartModelInput = z.infer<typeof PcPartModelInput>;

export function pcPartNameKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_·（）()]/g, '');
}

export interface PcPartListingRef {
  platform: PcPartPlatform;
  itemId: string;
}

// 京东国际（jd.hk）不是国行，不认
export function parsePcPartListingUrl(raw: string): PcPartListingRef | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'item.jd.com' || host === 'item.m.jd.com') {
    const match = /\/(?:product\/)?(\d{4,})\.html$/.exec(url.pathname);
    return match ? { platform: 'jd', itemId: match[1]! } : null;
  }
  return null;
}

export function pcPartListingUrl(ref: PcPartListingRef): string {
  return `https://item.jd.com/${ref.itemId}.html`;
}

export function pcPartShopProblem(platform: PcPartPlatform, shop: string | null): string | null {
  const name = shop?.trim() ?? '';
  if (!name) return '页面上没读到店铺名';
  return /自营/.test(name) ? null : `「${name}」不是${PC_PART_PLATFORM_LABELS[platform]}自营`;
}

export interface PcPartPricePoint {
  day: string;
  price: number;
  finalPrice: number;
  promo: string | null;
  inStock: boolean;
}

export interface PcPartDayPrice {
  day: string;
  price: number;
}

export function pcPartChange(series: PcPartDayPrice[], days: number): number | null {
  const latest = series.at(-1);
  if (!latest) return null;
  const target = shiftDay(latest.day, -days);
  const floor = shiftDay(target, -PC_PART_STALE_DAYS);
  let base: PcPartDayPrice | undefined;
  for (const point of series) {
    if (point.day > target) break;
    if (point.day >= floor) base = point;
  }
  if (!base || base.price <= 0) return null;
  return latest.price / base.price - 1;
}

import { shiftDay } from './event';
import { gameNameKey } from './game-names';

export const MINI_GAME_PLATFORMS = ['taptap', 'wechat', 'douyin'] as const;
export type MiniGamePlatform = (typeof MINI_GAME_PLATFORMS)[number];

export const MINI_GAME_PLATFORM_LABELS: Record<MiniGamePlatform, string> = {
  taptap: 'TapTap',
  wechat: '微信',
  douyin: '抖音',
};

export const MINI_GAME_CHARTS = {
  'taptap:new': {
    platform: 'taptap',
    label: '新品榜',
    basis: '按新品下载热度排，首发两周内的游戏',
  },
  'taptap:hot': { platform: 'taptap', label: '热门榜', basis: '按最近下载热度排' },
  'taptap:casual': { platform: 'taptap', label: '休闲榜', basis: '休闲品类，按最近下载热度排' },
  'taptap:game_jam': {
    platform: 'taptap',
    label: '聚光灯榜',
    basis: '按聚光灯 GameJam 的助力数排',
  },
  'wechat:popular': { platform: 'wechat', label: '人气榜', basis: '按近 7 天活跃情况排' },
  'wechat:bestseller': { platform: 'wechat', label: '畅销榜', basis: '按近 7 天付费情况排' },
  'wechat:most_played': { platform: 'wechat', label: '畅玩榜', basis: '按近 7 天受欢迎程度排' },
  'douyin:new': {
    platform: 'douyin',
    label: '新游榜',
    basis: '近期新上线的小游戏，按访问用户量排',
  },
  'douyin:popular': { platform: 'douyin', label: '热门榜', basis: '按访问用户量排' },
  'douyin:bestseller': { platform: 'douyin', label: '畅销榜', basis: '按广告消耗和付费情况排' },
  'douyin:publisher_heat': {
    platform: 'douyin',
    label: '发行人热度榜',
    basis: '按近 1 周发行人场景（达人推广）的营收能力排',
  },
} as const satisfies Record<
  string,
  {
    platform: MiniGamePlatform;
    label: string;
    basis: string;
  }
>;
export type MiniGameChart = keyof typeof MINI_GAME_CHARTS;
export const MINI_GAME_CHART_KEYS = Object.keys(MINI_GAME_CHARTS) as MiniGameChart[];

export function isMiniGameChart(value: string): value is MiniGameChart {
  return Object.hasOwn(MINI_GAME_CHARTS, value);
}

export function miniGameChartsOf(platform: MiniGamePlatform): MiniGameChart[] {
  return MINI_GAME_CHART_KEYS.filter((chart) => MINI_GAME_CHARTS[chart].platform === platform);
}

export const MINI_GAME_MAIN_CHARTS = {
  taptap: 'taptap:hot',
  wechat: 'wechat:popular',
  douyin: 'douyin:popular',
} as const satisfies Record<MiniGamePlatform, MiniGameChart>;

export function miniGameChartName(chart: MiniGameChart): string {
  const { platform, label } = MINI_GAME_CHARTS[chart];
  return `${MINI_GAME_PLATFORM_LABELS[platform]}${platform === 'taptap' ? ' ' : ''}${label}`;
}

export const TAPTAP_AI_TAG = 'TapTap制造';

export const GRAVITY_RANK_URLS: Record<Exclude<MiniGamePlatform, 'taptap'>, string> = {
  wechat: 'https://rank.gravity-engine.com/wechat/day/',
  douyin: 'https://rank.gravity-engine.com/douyin/day/',
};

export interface MiniGameListingInput {
  platform: MiniGamePlatform;
  platformId: string;
  name: string;
  url: string | null;
  developer: string | null;
  releasedOn: string | null;
  tags: string[];
  aiMade: boolean;
  iconUrl: string | null;
  detail: Record<string, unknown>;
}

export function miniGameIconUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  const url = trimmed?.startsWith('//') ? `https:${trimmed}` : trimmed;
  return url && /^https?:\/\/\S+$/i.test(url) ? url : null;
}

export type MiniGameRankChange = number | 'new';

export interface MiniGameRankInput {
  chart: MiniGameChart;
  day: string;
  platformId: string;
  rank: number;
}

export interface MiniGameSampleInput {
  platformId: string;
  followers: number | null;
  reviews: number | null;
  reservations: number | null;
  rating: number | null;
}

export function miniGameNameKey(name: string): string {
  return gameNameKey(name) || name.normalize('NFKC').toLowerCase().trim();
}

export type MiniGameChangeLog = Partial<Record<MiniGameChart, Record<string, MiniGameRankChange>>>;

export function mergeChangeLogs(
  previous: MiniGameChangeLog | undefined,
  next: MiniGameChangeLog,
  today: string,
  keepDays = 14,
): MiniGameChangeLog {
  const since = shiftDay(today, -keepDays);
  const merged: MiniGameChangeLog = {};
  for (const chart of new Set([
    ...Object.keys(previous ?? {}),
    ...Object.keys(next),
  ]) as Set<MiniGameChart>) {
    const days = Object.entries({ ...previous?.[chart], ...next[chart] }).filter(
      ([day]) => day >= since,
    );
    if (days.length > 0) merged[chart] = Object.fromEntries(days);
  }
  return merged;
}

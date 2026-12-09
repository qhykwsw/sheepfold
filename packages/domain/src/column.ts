import { OSS_CATEGORY_DOMAINS } from './oss';

export const COLUMNS = [
  'rankings',
  'competitions',
  'oss',
  'earnings',
  'giveaways',
  'licenses',
  'indie',
  'major_games',
  'mini_games',
  'mobile_revenue',
  'pc_parts',
] as const;
export type Column = (typeof COLUMNS)[number];

type MultiDomainColumn = 'oss' | 'earnings' | 'pc_parts';

export const COLUMN_DOMAINS: Record<Exclude<Column, MultiDomainColumn>, string> = {
  rankings: 'ai',
  competitions: 'ai',
  giveaways: 'game',
  licenses: 'game',
  indie: 'game',
  major_games: 'game',
  mini_games: 'game',
  mobile_revenue: 'game',
};

const EARNINGS_DOMAINS = ['ai', 'game'];
const PC_PART_DOMAINS = ['ai', 'game'];

export function columnDomains(column: Column): string[] {
  if (column === 'oss') return [...new Set(Object.values(OSS_CATEGORY_DOMAINS))];
  if (column === 'earnings') return EARNINGS_DOMAINS;
  if (column === 'pc_parts') return PC_PART_DOMAINS;
  return [COLUMN_DOMAINS[column]];
}

export const ARENAS = [
  'text',
  'webdev',
  'vision',
  'search',
  'text_to_image',
  'image_edit',
  'text_to_video',
  'image_to_video',
] as const;
export type Arena = (typeof ARENAS)[number];

export const ARENA_LABELS: Record<Arena, string> = {
  text: '文本',
  webdev: 'WebDev',
  vision: '视觉理解',
  search: '搜索',
  text_to_image: '文生图',
  image_edit: '图像编辑',
  text_to_video: '文生视频',
  image_to_video: '图生视频',
};

export const RANKING_SOURCES = ['artificial_analysis', 'lmarena'] as const;
export type RankingSource = (typeof RANKING_SOURCES)[number];

// Artificial Analysis 每天一份快照、隔一天几乎不动；LMArena 几天才发一期
export const RANKING_COMPARE_DAYS: Record<RankingSource, number | null> = {
  artificial_analysis: 7,
  lmarena: null,
};

export function llmBaseName(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/, '');
}

export const RANKING_SOURCE_LABELS: Record<RankingSource, string> = {
  lmarena: 'LMArena',
  artificial_analysis: 'Artificial Analysis',
};

export const AA_MEDIA_ARENAS = [
  'text_to_image',
  'image_editing',
  'text_to_video',
  'image_to_video',
  'text_to_speech',
] as const;
export type AaMediaArena = (typeof AA_MEDIA_ARENAS)[number];

export const AA_MEDIA_ARENA_LABELS: Record<AaMediaArena, string> = {
  text_to_image: '文生图',
  image_editing: '图像编辑',
  text_to_video: '文生视频',
  image_to_video: '图生视频',
  text_to_speech: '语音合成',
};

export interface ArenaEntry {
  source: RankingSource;
  arena: Arena | AaMediaArena;
  publishDate: string;
  rank: number;
  modelName: string;
  organization: string | null;
  license: string | null;
  rating: number;
  ratingLower: number | null;
  ratingUpper: number | null;
  votes: number | null;
}

export interface LlmBenchmark {
  day: string;
  // AA 的稳定 id，名称和 slug 可能会变
  modelId: string;
  name: string;
  creator: string | null;
  intelligenceIndex: number | null;
  codingIndex: number | null;
  mathIndex: number | null;
  priceBlended: number | null;
  priceInput: number | null;
  priceOutput: number | null;
  outputSpeed: number | null;
  timeToFirstToken: number | null;
}

export const GIVEAWAY_SOURCES = ['epic', 'gamerpower'] as const;
export type GiveawaySource = (typeof GIVEAWAY_SOURCES)[number];

export interface Giveaway {
  source: GiveawaySource;
  externalId: string;
  title: string;
  platforms: string;
  worth: string | null;
  imageUrl: string | null;
  url: string;
  description: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

export const CALENDAR_KINDS = ['license_batch', 'earnings'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  license_batch: '版号',
  earnings: '财报',
};

export interface CalendarEntry {
  kind: CalendarKind;
  source: string;
  externalId: string;
  date: string;
  title: string;
  subject: string;
  url: string | null;
  detail: Record<string, unknown>;
}

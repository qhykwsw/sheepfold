import { z } from 'zod';
import { DomainSlug, type SourceType } from './source';
import { GameMention } from './games';

export const ITEM_STAGES = ['extract', 'enrich', 'embed', 'done', 'skipped', 'failed'] as const;
export type ItemStage = (typeof ITEM_STAGES)[number];

export const ACTIVE_ITEM_STAGES = ['extract', 'enrich', 'embed'] as const;

export const GATEWAY_FAILURE_PREFIX = 'LLM 网关故障：';

export function isGatewayFailureMessage(message: string): boolean {
  return message.startsWith(GATEWAY_FAILURE_PREFIX);
}
export type ActiveItemStage = (typeof ACTIVE_ITEM_STAGES)[number];

export const ITEM_STAGE_LABELS: Record<ItemStage, string> = {
  extract: '取正文',
  enrich: '分析与翻译',
  embed: '向量化',
  done: '完成',
  skipped: '跳过',
  failed: '失败',
};

export const BODY_SOURCES = ['feed', 'extracted', 'none'] as const;
export type BodySource = (typeof BODY_SOURCES)[number];

export const PROCESS_RECENT_DAYS = 7;

export function initialStage(
  publishedAt: Date | null,
  discoveredAt: Date,
  firstFetch = false,
): ItemStage {
  // 首次抓取时没有发布时间的条目分不清新旧（如版号公示的往期批次），按历史存档处理
  if (!publishedAt) return firstFetch ? 'skipped' : 'extract';
  const age = discoveredAt.getTime() - publishedAt.getTime();
  return age > PROCESS_RECENT_DAYS * 86_400_000 ? 'skipped' : 'extract';
}

const FEED_ONLY_TYPES: readonly SourceType[] = ['hotlist', 'social', 'research', 'financial'];

export const MIN_FEED_BODY_CHARS = 600;

export function needsExtraction(type: SourceType, feedBodyChars: number): boolean {
  return !FEED_ONLY_TYPES.includes(type) && feedBodyChars < MIN_FEED_BODY_CHARS;
}

// 摘录末尾常跟着单独一行的原文链接或数字（游侠网订阅内容末尾的"0"）
const TRAILING_NOISE = /\n\s*(?:\[[^\]\n]*\]\([^)\n]*\)|\d+)\s*$/u;

export function isFeedExcerpt(input: {
  body: string | null;
  bodySource: BodySource | null;
  sourceType: SourceType;
}): boolean {
  if (!input.body || input.bodySource !== 'feed') return false;
  let text = input.body.trim();
  while (TRAILING_NOISE.test(text)) text = text.replace(TRAILING_NOISE, '').trimEnd();
  text = text.replace(/[*_~`]+$/u, '');
  if (!needsExtraction(input.sourceType, [...text].length)) return false;
  if (/(?:…|\.\.\.|\[…\]|\[\.\.\.\])$/u.test(text)) return true;
  return !/[。！？!?.」』”"）)】》]$/u.test(text);
}

// 按 GPT-6 Luna 的打分定：达到它的约占一成
export const IMPORTANT_THRESHOLD = 65;

export const ItemAnalysis = z.object({
  language: z.string().min(2).max(8),
  titleZh: z.string().min(1),
  summaryZh: z.string(),
  keyPoints: z.array(z.string()).max(5),
  domains: z.array(DomainSlug),
  importance: z.number().int().min(0).max(100),
  importanceReason: z.string(),
  games: z.array(GameMention).max(8),
});
export type ItemAnalysis = z.infer<typeof ItemAnalysis>;

export function resolveItemDomains(
  sourceDomains: readonly string[],
  judged: readonly string[],
): string[] {
  if (sourceDomains.length === 0) return [...judged];
  if (sourceDomains.length === 1) return [...sourceDomains];
  const picked = sourceDomains.filter((d) => judged.includes(d));
  return picked.length > 0 ? picked : [...sourceDomains];
}

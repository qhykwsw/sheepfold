import { z } from 'zod';

export const SOURCE_TYPES = [
  'official',
  'government',
  'financial',
  'report',
  'open_source',
  'research',
  'media',
  'social',
  'kol',
  'hotlist',
] as const;
export const SourceType = z.enum(SOURCE_TYPES);
export type SourceType = z.infer<typeof SourceType>;

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  official: '官网',
  government: '政府',
  financial: '公告',
  report: '行业报告',
  open_source: '开源',
  research: '研究',
  media: '媒体',
  social: '社媒',
  kol: 'KOL',
  hotlist: '热榜',
};

export const DomainSlug = z.string().regex(/^[a-z][a-z0-9-]*$/);
export type DomainSlug = z.infer<typeof DomainSlug>;

export const SOURCE_TIERS = ['S', 'A', 'B', 'C'] as const;
export const SourceTier = z.enum(SOURCE_TIERS);
export type SourceTier = z.infer<typeof SourceTier>;

export const SOURCE_HEALTH = ['pending', 'healthy', 'failing', 'broken'] as const;
export type SourceHealth = (typeof SOURCE_HEALTH)[number];

export const BROKEN_AFTER_CONSECUTIVE_FAILURES = 3;

export function healthAfterFailure(consecutiveFailures: number): SourceHealth {
  return consecutiveFailures >= BROKEN_AFTER_CONSECUTIVE_FAILURES ? 'broken' : 'failing';
}

export const JsonField = z.union([
  z.string(),
  z.object({
    path: z.string(),
    prefix: z.string().optional(),
    format: z.enum(['unix', 'unix_ms', 'iso']).optional(),
  }),
]);
export type JsonField = z.infer<typeof JsonField>;

export const HtmlField = z.object({
  selector: z.string(),
  attr: z.string().optional(),
});
export type HtmlField = z.infer<typeof HtmlField>;

const configCommon = {
  headers: z.record(z.string(), z.string()).optional(),
  allowEmpty: z.boolean().optional(),
};

export const RssConfig = z.object({ kind: z.literal('rss'), url: z.url(), ...configCommon });
export const RsshubConfig = z.object({
  kind: z.literal('rsshub'),
  route: z.string().startsWith('/'),
  ...configCommon,
});
export const JsonConfig = z.object({
  kind: z.literal('json'),
  url: z.url(),
  itemsPath: z.string(),
  fields: z.object({
    id: JsonField.optional(),
    title: JsonField,
    url: JsonField,
    publishedAt: JsonField.optional(),
    summary: JsonField.optional(),
    author: JsonField.optional(),
  }),
  ...configCommon,
});
export const HtmlConfig = z.object({
  kind: z.literal('html'),
  url: z.url(),
  itemSelector: z.string(),
  fields: z.object({
    title: HtmlField,
    url: HtmlField,
    publishedAt: HtmlField.optional(),
    summary: HtmlField.optional(),
    author: HtmlField.optional(),
  }),
  ...configCommon,
});
export const WechatConfig = z.object({
  kind: z.literal('wechat'),
  feedId: z.string().min(1),
  ...configCommon,
});
export const CodeConfig = z.object({
  kind: z.literal('code'),
  adapter: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
  ...configCommon,
});

export const SourceConfig = z.discriminatedUnion('kind', [
  RssConfig,
  RsshubConfig,
  JsonConfig,
  HtmlConfig,
  WechatConfig,
  CodeConfig,
]);
export type SourceConfig = z.infer<typeof SourceConfig>;

export const CONFIG_AUTHORS = ['seed', 'human', 'agent'] as const;
export type ConfigAuthor = (typeof CONFIG_AUTHORS)[number];

export const SourceSeed = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  type: SourceType,
  domains: z.array(DomainSlug).default([]),
  tier: SourceTier,
  language: z.string().min(2),
  intervalMinutes: z.number().int().min(5),
  config: SourceConfig,
  enabled: z.boolean().default(true),
  notes: z.string().optional(),
  entity: z.string().optional(),
});
export type SourceSeed = z.infer<typeof SourceSeed>;

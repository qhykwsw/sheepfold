import { z } from 'zod';
import { SourceTier, type SourceSeed } from './source';

export const ENTITY_KINDS = ['organization', 'person'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

const oneOrMany = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]));

export const EntityAccounts = z
  .object({
    x: oneOrMany,
    wechat: z.object({ name: z.string().min(1), feedId: z.string().optional() }).optional(),
    hf: z.string().optional(),
    sec: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    us: z
      .string()
      .regex(/^[A-Z][A-Z.]{0,5}$/)
      .optional(),
    hk: z
      .string()
      .regex(/^\d{5}$/)
      .optional(),
    cn: z.object({ code: z.string().regex(/^\d{6}$/), orgId: z.string().min(1) }).optional(),
    bsky: z.string().optional(),
    youtube: z.string().optional(),
    bilibili: z.string().optional(),
  })
  .strict();
export type EntityAccounts = z.infer<typeof EntityAccounts>;

export const EntityConfig = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  kind: z.enum(ENTITY_KINDS),
  aliases: z.array(z.string().min(2)).default([]),
  tier: SourceTier.default('A'),
  accounts: EntityAccounts.default({ x: [] }),
  earningsSegment: z.string().min(1).optional(),
});
export type EntityConfig = z.infer<typeof EntityConfig>;

export const XAccountConfig = z.object({
  handle: z.string().min(1),
  name: z.string().min(1),
  note: z.string().optional(),
});
export type XAccountConfig = z.infer<typeof XAccountConfig>;

const hfModels = (org: string) => ({
  kind: 'json' as const,
  url: `https://huggingface.co/api/models?author=${org}&sort=createdAt&direction=-1&limit=30`,
  itemsPath: '$[*]',
  fields: {
    id: '$.id',
    title: '$.id',
    url: { path: '$.id', prefix: 'https://huggingface.co/' },
    publishedAt: { path: '$.createdAt', format: 'iso' as const },
  },
});

export function entitySources(
  domain: { slug: string; name: string },
  entities: readonly EntityConfig[],
  wechatFeedIds: ReadonlyMap<string, string> = new Map(),
): SourceSeed[] {
  const seeds: SourceSeed[] = [];
  for (const entity of entities) {
    const { accounts } = entity;
    const own = (
      slug: string,
      name: string,
      seed: Pick<SourceSeed, 'type' | 'language' | 'intervalMinutes' | 'config'> & {
        notes?: string;
      },
    ) =>
      seeds.push({
        slug,
        name,
        domains: [domain.slug],
        tier: entity.tier,
        enabled: true,
        entity: entity.slug,
        ...seed,
      });
    const firstParty = entity.kind === 'organization' ? 'official' : 'social';
    if (accounts.hf) {
      own(`hf-${entity.slug}`, `Hugging Face：${entity.name} 新模型`, {
        type: 'open_source',
        language: 'en',
        intervalMinutes: 60,
        config: hfModels(accounts.hf),
        notes: '按创建时间倒序，新仓库出现即是权重首发信号。',
      });
    }
    if (accounts.sec) {
      own(`sec-${entity.slug}`, `SEC EDGAR：${entity.name}`, {
        type: 'financial',
        language: 'en',
        intervalMinutes: 120,
        config: { kind: 'code', adapter: 'sec-filings', params: { cik: accounts.sec } },
        notes:
          '经 SEC 官方 submissions 接口取最近的文件（不含内部人持股申报），近两天的 6-K、8-K 附上新闻稿开头；抓取时 User-Agent 带 SEC_CONTACT_EMAIL（仅发给 sec.gov）。',
      });
    }
    const feedId = accounts.wechat?.feedId ?? wechatFeedIds.get(accounts.wechat?.name ?? '');
    if (accounts.wechat && feedId) {
      own(`wechat-${entity.slug}`, `公众号：${accounts.wechat.name}`, {
        type: firstParty,
        language: 'zh',
        intervalMinutes: 360,
        config: { kind: 'wechat', feedId },
      });
    }
    if (accounts.bsky) {
      own(`bsky-${entity.slug}`, `Bluesky：${entity.name}`, {
        type: firstParty,
        language: 'en',
        intervalMinutes: 60,
        config: { kind: 'rsshub', route: `/bsky/profile/${accounts.bsky}` },
      });
    }
    if (accounts.youtube) {
      own(`youtube-${entity.slug}`, `YouTube：${entity.name}`, {
        type: firstParty,
        language: 'en',
        intervalMinutes: 180,
        config: {
          kind: 'rss',
          url: `https://www.youtube.com/feeds/videos.xml?channel_id=${accounts.youtube}`,
        },
      });
    }
    if (accounts.bilibili) {
      own(`bilibili-${entity.slug}`, `B 站：${entity.name}`, {
        type: firstParty,
        language: 'zh',
        intervalMinutes: 180,
        config: { kind: 'rsshub', route: `/bilibili/user/video/${accounts.bilibili}` },
      });
    }
  }

  const listed = entities.filter((e) => e.accounts.hk);
  if (listed.length > 0) {
    seeds.push({
      slug: `hkex-${domain.slug}`,
      name: `港交所披露易：${domain.name}关注对象公告`,
      type: 'financial',
      domains: [domain.slug],
      tier: 'A',
      language: 'zh',
      intervalMinutes: 120,
      enabled: true,
      config: {
        kind: 'code',
        adapter: 'hkex-announcements',
        params: { stockCodes: listed.map((e) => e.accounts.hk!) },
        allowEmpty: true,
      },
      notes: `汇总这个领域里带港股代码的关注对象：${listed.map((e) => `${e.name} ${e.accounts.hk}`).join('、')}。`,
    });
  }
  const aShares = entities.filter((e) => e.accounts.cn);
  if (aShares.length > 0) {
    seeds.push({
      slug: `cninfo-${domain.slug}`,
      name: `巨潮资讯：${domain.name}关注对象公告`,
      type: 'financial',
      domains: [domain.slug],
      tier: 'A',
      language: 'zh',
      intervalMinutes: 120,
      enabled: true,
      config: {
        kind: 'code',
        adapter: 'cninfo-announcements',
        params: {
          stocks: aShares.map((e) => ({ ...e.accounts.cn!, name: e.name })),
        },
      },
      notes: `汇总这个领域里带 A 股代码的关注对象：${aShares.map((e) => e.name).join('、')}。`,
    });
  }
  return seeds;
}

export interface EntityMatcher {
  slug: string;
  domain: string;
  name: string;
  kind: EntityKind;
  aliases: readonly string[];
  xHandles: readonly string[];
}

export function xHandleOf(url: string): string | null {
  return url.match(/^https:\/\/(?:x|twitter)\.com\/([^/]+)\/status\//i)?.[1]?.toLowerCase() ?? null;
}

export function mentionedEntities(
  text: string,
  matchers: readonly EntityMatcher[],
): EntityMatcher[] {
  const lower = text.toLowerCase();
  return matchers.filter((matcher) =>
    matcher.aliases.some((alias) => {
      if (/[一-鿿]/.test(alias)) return alias.length >= 2 && text.includes(alias);
      const escaped = alias.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lower);
    }),
  );
}

export function xAuthorEntity(
  url: string,
  title: string,
  matchers: readonly EntityMatcher[],
): EntityMatcher | undefined {
  const handle = xHandleOf(url);
  if (!handle || /^RT\s/.test(title)) return undefined;
  return matchers.find((matcher) => matcher.xHandles.includes(handle));
}

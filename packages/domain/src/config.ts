import { z } from 'zod';
import { EntityConfig, entitySources, XAccountConfig } from './entity';
import { DomainSlug, SourceSeed } from './source';

const DedicatedSourceSeed = SourceSeed.extend({ domains: z.array(DomainSlug).optional() });

export const DomainConfig = z.object({
  name: z.string().min(1),
  order: z.number().int().optional(),
  description: z.string().min(1),
  importance: z.string().min(1),
  brief: z.union([z.literal(false), z.object({ limit: z.number().int().min(1).max(20) })]),
  entities: z.array(EntityConfig).default([]),
  xAccounts: z.array(XAccountConfig).default([]),
  sources: z.array(DedicatedSourceSeed).default([]),
});
export type DomainConfig = z.infer<typeof DomainConfig>;

export const GeneralSourcesConfig = z.object({
  sources: z.array(SourceSeed.omit({ domains: true })).default([]),
});
export type GeneralSourcesConfig = z.infer<typeof GeneralSourcesConfig>;

export interface DomainSeed {
  slug: DomainSlug;
  name: string;
  description: string;
  importanceCriteria: string;
  briefLimit: number | null;
  position: number;
}

export interface EntitySeed extends EntityConfig {
  domain: DomainSlug;
  position: number;
}

export interface PlatformAccountSeed {
  platform: 'x' | 'wechat';
  handle: string;
  domain: DomainSlug;
  entity: string | null;
  externalId: string | null;
}

export function expandConfig(
  domains: readonly { slug: string; config: DomainConfig }[],
  general: GeneralSourcesConfig,
  wechatFeedIds: ReadonlyMap<string, string> = new Map(),
): {
  domains: DomainSeed[];
  sources: SourceSeed[];
  entities: EntitySeed[];
  platformAccounts: PlatformAccountSeed[];
} {
  const known = new Set(domains.map((d) => d.slug));
  const sources: SourceSeed[] = [];
  for (const { slug, config } of domains) {
    for (const source of config.sources) {
      const sourceDomains = source.domains ?? [slug];
      if (!sourceDomains.includes(slug)) {
        throw new Error(`信源 ${source.slug} 写在 ${slug}.yaml 里，domains 却不包含 ${slug}`);
      }
      const unknown = sourceDomains.filter((d) => !known.has(d));
      if (unknown.length > 0) {
        throw new Error(`信源 ${source.slug} 引用了没有配置的领域：${unknown.join('、')}`);
      }
      sources.push({ ...source, domains: sourceDomains });
    }
    sources.push(...entitySources({ slug, name: config.name }, config.entities, wechatFeedIds));
  }
  sources.push(...general.sources.map((source) => ({ ...source, domains: [] })));

  const seen = new Set<string>();
  for (const source of sources) {
    if (seen.has(source.slug)) throw new Error(`信源 slug 重复：${source.slug}`);
    seen.add(source.slug);
  }

  const entities = domains.flatMap(({ slug, config }) =>
    config.entities.map((entity) => ({ ...entity, domain: slug })),
  );
  const entitySlugs = new Set<string>();
  for (const entity of entities) {
    if (entitySlugs.has(entity.slug)) throw new Error(`关注对象 slug 重复：${entity.slug}`);
    entitySlugs.add(entity.slug);
  }

  const platformAccounts: PlatformAccountSeed[] = [];
  const addAccount = (account: PlatformAccountSeed) => {
    const key = `${account.platform}:${account.handle}`;
    if (platformAccounts.some((a) => `${a.platform}:${a.handle}` === key)) {
      throw new Error(`账号重复：${key}`);
    }
    platformAccounts.push(account);
  };
  for (const { slug, config } of domains) {
    for (const entity of config.entities) {
      for (const handle of entity.accounts.x) {
        addAccount({
          platform: 'x',
          handle: handle.toLowerCase(),
          domain: slug,
          entity: entity.slug,
          externalId: null,
        });
      }
      const wechat = entity.accounts.wechat;
      if (wechat) {
        addAccount({
          platform: 'wechat',
          handle: wechat.name,
          domain: slug,
          entity: entity.slug,
          externalId: wechat.feedId ?? null,
        });
      }
    }
    for (const account of config.xAccounts) {
      addAccount({
        platform: 'x',
        handle: account.handle.toLowerCase(),
        domain: slug,
        entity: null,
        externalId: null,
      });
    }
  }

  return {
    domains: domains.map(({ slug, config }, position) => ({
      slug,
      name: config.name,
      description: config.description.trim(),
      importanceCriteria: config.importance.trim(),
      briefLimit: config.brief === false ? null : config.brief.limit,
      position,
    })),
    sources,
    entities: entities.map((entity, position) => ({ ...entity, position })),
    platformAccounts,
  };
}

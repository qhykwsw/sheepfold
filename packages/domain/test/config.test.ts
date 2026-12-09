import { describe, expect, it } from 'vitest';
import { DomainConfig, expandConfig, GeneralSourcesConfig } from '../src/config';

const source = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  name: slug,
  type: 'media',
  tier: 'B',
  language: 'en',
  intervalMinutes: 60,
  config: { kind: 'rss', url: `https://example.com/${slug}.xml` },
  ...extra,
});
const domain = (sources: unknown[], brief: unknown = { limit: 3 }) =>
  DomainConfig.parse({ name: 'X', description: '关注说明', importance: '标准', brief, sources });

describe('expandConfig', () => {
  it('专属信源默认属于所在领域，综合信源没有领域；简报 false 记为 null', () => {
    const { domains, sources } = expandConfig(
      [
        { slug: 'ai', config: domain([source('a'), source('b', { domains: ['ai', 'game'] })]) },
        { slug: 'game', config: domain([], false) },
      ],
      GeneralSourcesConfig.parse({ sources: [source('hot')] }),
    );
    expect(sources.map((s) => [s.slug, s.domains])).toEqual([
      ['a', ['ai']],
      ['b', ['ai', 'game']],
      ['hot', []],
    ]);
    expect(domains.map((d) => [d.slug, d.briefLimit, d.position])).toEqual([
      ['ai', 3, 0],
      ['game', null, 1],
    ]);
  });

  it('拒绝不含所在领域、引用未配置领域、slug 重复的信源', () => {
    const general = GeneralSourcesConfig.parse({});
    expect(() =>
      expandConfig([{ slug: 'ai', config: domain([source('a', { domains: ['game'] })]) }], general),
    ).toThrow('不包含 ai');
    expect(() =>
      expandConfig(
        [{ slug: 'ai', config: domain([source('a', { domains: ['ai', 'game'] })]) }],
        general,
      ),
    ).toThrow('没有配置的领域');
    expect(() =>
      expandConfig([{ slug: 'ai', config: domain([source('a'), source('a')]) }], general),
    ).toThrow('slug 重复');
  });
});

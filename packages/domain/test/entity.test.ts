import { describe, expect, it } from 'vitest';
import {
  EntityConfig,
  entitySources,
  mentionedEntities,
  xAuthorEntity,
  type EntityMatcher,
} from '../src/entity';

const entity = (raw: Record<string, unknown>) =>
  EntityConfig.parse({ kind: 'organization', ...raw });

describe('entitySources', () => {
  it('一个账号一个信源，港股和 A 股各汇成一个；公众号有 feedId 才生成', () => {
    const seeds = entitySources(
      { slug: 'game', name: '游戏' },
      [
        entity({
          slug: 'tencent',
          name: '腾讯',
          accounts: { hk: '00700', hf: 'tencent', wechat: { name: '腾讯游戏' } },
        }),
        entity({ slug: 'netease', name: '网易', accounts: { hk: '09999', sec: '0001110646' } }),
        entity({
          slug: 'g-bits',
          name: '吉比特',
          accounts: { cn: { code: '603444', orgId: '9900028872' } },
        }),
        entity({
          slug: 'xd',
          name: '心动',
          kind: 'person',
          accounts: { wechat: { name: '心动' } },
        }),
      ],
      new Map([['心动', 'MP_WXS_1']]),
    );
    expect(seeds.map((s) => [s.slug, s.type, s.entity, s.domains])).toEqual([
      ['hf-tencent', 'open_source', 'tencent', ['game']],
      ['sec-netease', 'financial', 'netease', ['game']],
      ['wechat-xd', 'social', 'xd', ['game']],
      ['hkex-game', 'financial', undefined, ['game']],
      ['cninfo-game', 'financial', undefined, ['game']],
    ]);
    expect(seeds.find((s) => s.slug === 'hkex-game')?.config).toMatchObject({
      params: { stockCodes: ['00700', '09999'] },
    });
    expect(seeds.find((s) => s.slug === 'cninfo-game')?.config).toMatchObject({
      params: { stocks: [{ code: '603444', orgId: '9900028872', name: '吉比特' }] },
    });
  });
});

const matcher = (slug: string, aliases: string[], xHandles: string[] = []): EntityMatcher => ({
  slug,
  domain: 'game',
  name: slug,
  kind: 'organization',
  aliases,
  xHandles,
});

describe('认出关注对象', () => {
  const ea = matcher('ea', ['EA', 'Electronic Arts'], ['ea']);
  const tencent = matcher('tencent', ['腾讯游戏']);

  it('英文别名按整词匹配，中文按子串匹配，只看别名', () => {
    expect(mentionedEntities('EA 宣布裁员', [ea, tencent])).toEqual([ea]);
    expect(mentionedEntities('A new IDEA plugin', [ea])).toEqual([]);
    expect(mentionedEntities('腾讯游戏发布会定档', [ea, tencent])).toEqual([tencent]);
    expect(mentionedEntities('tencent', [matcher('tencent', [])])).toEqual([]);
  });

  it('X 帖子的作者是关注对象时认出来，转发的不算', () => {
    expect(xAuthorEntity('https://x.com/EA/status/1', 'New trailer', [ea])).toBe(ea);
    expect(xAuthorEntity('https://x.com/EA/status/1', 'RT Someone: hi', [ea])).toBeUndefined();
    expect(xAuthorEntity('https://example.com/ea', 'x', [ea])).toBeUndefined();
  });
});

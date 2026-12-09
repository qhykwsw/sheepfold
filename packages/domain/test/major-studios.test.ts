import { describe, expect, it } from 'vitest';
import {
  createMajorStudioMatcher,
  majorStudioReason,
  MajorStudiosConfig,
  studioNameForm,
} from '../src';

const studio = (slug: string, name: string, names: string[], subsidiaries: string[][] = []) => ({
  slug,
  name,
  names,
  fiscalYear: '2025',
  revenue: '很多',
  revenueUsd: 10,
  source: `https://example.com/${slug}`,
  subsidiaries: subsidiaries.map(([sub, ...other]) => ({
    name: sub!,
    names: other,
    stake: '全资',
    source: `https://example.com/${slug}/${sub}`,
  })),
});

const config = MajorStudiosConfig.parse({
  studios: [
    studio(
      'tencent',
      '腾讯',
      ['Tencent Games', '腾讯游戏', 'Level Infinite'],
      [
        ['Riot Games', '拳头游戏'],
        ['Klei Entertainment', 'Klei'],
      ],
    ),
    studio(
      'microsoft',
      '微软',
      ['Xbox Game Studios', 'Microsoft'],
      [['King Digital Entertainment', 'King'], ['Playground Games']],
    ),
    studio('sega-sammy', '世嘉飒美', ['SEGA', 'Atlus']),
  ],
});
const matcher = createMajorStudioMatcher(config);
const find = (developer: string, publisher = '') =>
  matcher.find([developer], publisher ? [publisher] : []);

describe('大厂名单', () => {
  it('不分大小写、全半角，去掉公司后缀和地区括注', () => {
    expect(studioNameForm('CAPCOM Co., Ltd.')).toBe('capcom');
    expect(studioNameForm('腾讯科技（深圳）有限公司')).toBe('腾讯科技');
    expect(find('ＳＥＧＡ CORPORATION')?.slug).toBe('sega-sammy');
    expect(find('Riot Games, Inc.')?.slug).toBe('tencent');
    expect(find('RiotGames')?.slug).toBe('tencent');
  });

  it('子公司算到母公司，开发商或发行商任何一方命中就是', () => {
    expect(find('Klei')).toEqual({
      slug: 'tencent',
      studio: '腾讯',
      role: 'developer',
      company: 'Klei',
    });
    expect(find('Indie Dev', 'Level Infinite')).toMatchObject({
      slug: 'tencent',
      role: 'publisher',
    });
    expect(find('Indie Dev', 'Indie Publisher')).toBeNull();
    expect(majorStudioReason(find('Indie Dev', 'Level Infinite')!)).toBe('发行商属于腾讯');
    expect(
      majorStudioReason({ slug: 'sega-sammy', studio: 'SEGA', role: 'developer', company: 'SEGA' }),
    ).toBe('开发商属于 SEGA');
  });

  it('多个单词、6 个字母以上的单词和两个以上汉字的写法还匹配以它开头的写法', () => {
    expect(find('Tencent Games (Shenzhen)')?.slug).toBe('tencent');
    expect(find('腾讯游戏天美工作室群')?.slug).toBe('tencent');
    expect(find('Microsoft Studios')?.slug).toBe('microsoft');
    expect(find('King')?.slug).toBe('microsoft');
    expect(find('King Art Games')).toBeNull();
    expect(find('Playground Squad')).toBeNull();
    expect(find('Segal Games')).toBeNull();
  });

  it('slug 不能重复，收入要过 10 亿美元', () => {
    expect(() =>
      MajorStudiosConfig.parse({ studios: [studio('a', 'A', ['A']), studio('a', 'B', ['B'])] }),
    ).toThrow(/重复/);
    expect(() =>
      MajorStudiosConfig.parse({ studios: [{ ...studio('a', 'A', ['A']), revenueUsd: 0.5 }] }),
    ).toThrow();
  });
});

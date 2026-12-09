import { loadMajorStudios } from '@sheepfold/db';
import { createMajorStudioMatcher } from '@sheepfold/domain';
import { describe, expect, it } from 'vitest';

const config = await loadMajorStudios();
const matcher = createMajorStudioMatcher(config);
const slugOf = (company: string) => matcher.find([company], [])?.slug ?? null;

describe('大厂名单', () => {
  it('每家的每个写法都认回自己，不会被别家的写法抢走', () => {
    const conflicts = config.studios.flatMap((studio) =>
      [studio.name, ...studio.names, ...studio.subsidiaries.flatMap((s) => [s.name, ...s.names])]
        .filter((name) => slugOf(name) !== studio.slug)
        .map((name) => `${studio.slug}: ${name} → ${slugOf(name)}`),
    );
    expect(conflicts).toEqual([]);
  });

  it('子公司、发行品牌和商店上的写法变体', () => {
    expect(slugOf('Level Infinite')).toBe('tencent');
    expect(slugOf('Riot Games, Inc.')).toBe('tencent');
    expect(slugOf('Grinding Gear Games')).toBe('tencent');
    expect(slugOf('Cygames, Inc.')).toBe('cyberagent');
    expect(slugOf('Bethesda Softworks')).toBe('microsoft');
    expect(slugOf('Ubisoft Montreal')).toBe('ubisoft');
    expect(slugOf('网易游戏')).toBe('netease');
    expect(slugOf('Disney')).toBe('disney');
  });

  it('不是大厂的不在名单里', () => {
    for (const company of [
      '雷霆游戏',
      'XD',
      'Perfect World Entertainment',
      'KOEI TECMO GAMES CO., LTD.',
      'Pearl Abyss',
      'Remedy Entertainment',
      'IO Interactive A/S',
      'Coffee Stain Publishing',
      '505 Games',
      'tinyBuild',
      'Devolver Digital',
      'King Art Games',
      'Team Cherry',
    ]) {
      expect(slugOf(company), company).toBeNull();
    }
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAppleGrossingChart, parseAppleLookup } from '../src/columns/apple-grossing';

describe('苹果畅销榜', () => {
  it('名次是列表里的位置，链接去掉统计参数，取最大的图标', () => {
    const { games, ranks } = parseAppleGrossingChart(
      readFileSync(new URL('./fixtures/apple-grossing.json', import.meta.url), 'utf8'),
    );
    expect(games).toHaveLength(3);
    expect(games[0]).toMatchObject({ appId: '989673964', name: '王者荣耀' });
    expect(games[0]?.url).not.toContain('?');
    expect(games[0]?.iconUrl).toContain('100x100');
    expect(ranks.map((rank) => rank.rank)).toEqual([1, 2, 3]);
  });

  it('按 id 查到的应用信息', () => {
    expect(
      parseAppleLookup(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              trackId: 989673964,
              trackName: '王者荣耀 ',
              artistName: 'Tencent',
              artworkUrl100: 'https://example.com/100x100bb.jpg',
              trackViewUrl: 'https://apps.apple.com/cn/app/id989673964?uo=4',
            },
          ],
        }),
      ),
    ).toEqual([
      {
        appId: '989673964',
        name: '王者荣耀',
        publisher: 'Tencent',
        iconUrl: 'https://example.com/100x100bb.jpg',
        url: 'https://apps.apple.com/cn/app/id989673964',
      },
    ]);
  });
});

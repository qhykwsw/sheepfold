import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGravityPage } from '../src/columns/mini-games';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/mini-games/${name}`, import.meta.url), 'utf8');

describe('引力引擎榜单', () => {
  it('榜单换成自己的写法，名次的日期取榜单的数据日期，名次变化记进 detail', () => {
    const page = parseGravityPage(fixture('gravity-douyin.html'), 'douyin');
    expect(page.unknown).toEqual([]);
    expect(page.ranks).toEqual([
      { chart: 'douyin:popular', day: '2026-11-27', platformId: 'tta196d72b3ea8917302', rank: 1 },
      { chart: 'douyin:popular', day: '2026-11-27', platformId: 'tt4cf23a4fd28ae1d902', rank: 12 },
      { chart: 'douyin:new', day: '2026-11-27', platformId: 'ttcda4bb1953df1d1007', rank: 1 },
      { chart: 'douyin:new', day: '2026-11-27', platformId: 'tt9d4bebf6032eda9602', rank: 5 },
    ]);
    const byName = new Map(page.listings.map((listing) => [listing.name, listing]));
    expect(byName.get('像素世界对决')).toMatchObject({
      platform: 'douyin',
      url: null,
      developer: '厦门猫咪游网络科技有限公司',
      iconUrl: null,
      detail: { changes: { 'douyin:new': { '2026-11-27': 42 } } },
    });
    expect(byName.get('羊了个羊：星球')?.iconUrl).toBe(
      'https://gravity-client-resource.oss-cn-hangzhou.aliyuncs.com/mini_game_icon/tta196d72b3ea8917302.png',
    );
    expect(byName.get('暴走植物园')?.iconUrl).toBeNull();
    expect(byName.get('脑洞谜题等你来')?.detail).toEqual({
      changes: { 'douyin:popular': { '2026-11-27': 'new' } },
    });
  });

  it('不认识的榜不收，页面里没有数据时报错', () => {
    const html = `<script id="rank-initial-state" type="application/json">${JSON.stringify({
      ranks: [
        {
          type: 'friends',
          title: '朋友榜',
          data: {
            list: [
              {
                ranking: 1,
                stat_datetime: '2026-11-27',
                change: 0,
                app_info: { mini_app_id: 'wx1', app_name: '某游戏' },
              },
            ],
          },
        },
      ],
    })}</script>`;
    expect(parseGravityPage(html, 'wechat')).toEqual({
      listings: [],
      ranks: [],
      unknown: ['friends（朋友榜）'],
    });
    expect(() => parseGravityPage('<html></html>', 'wechat')).toThrow(/改版/);
  });
});

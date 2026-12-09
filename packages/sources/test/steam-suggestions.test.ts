import { describe, expect, it } from 'vitest';
import { parseSteamSuggestions } from '../src/columns/steam';

describe('parseSteamSuggestions', () => {
  it('只要游戏，发售日按北京时间取日期，未发售的为空', () => {
    const body = JSON.stringify({
      response: {
        metadata: { total_matching_records: 3 },
        store_items: [
          {
            appid: 4348910,
            type: 0,
            name: '深空当铺：可能是偷的 ',
            basic_info: {
              short_description: '赛博朋克店铺经营模拟',
              developers: [{ name: 'Questing Goose Studio' }],
              publishers: [{ name: 'tinyBuild', creator_clan_account_id: 6858705 }],
            },
            release: { steam_release_date: 1793203200 },
            reviews: { summary_filtered: { review_count: 39956, percent_positive: 88 } },
          },
          { appid: 1, type: 1, name: 'Some Demo' },
          {
            appid: 2,
            type: 0,
            name: '即将推出',
            release: { is_coming_soon: true, steam_release_date: 1 },
          },
          { id: 3, success: 0 },
        ],
      },
    });
    expect(parseSteamSuggestions(body)).toEqual([
      {
        appId: 4348910,
        name: '深空当铺：可能是偷的',
        developers: ['Questing Goose Studio'],
        publishers: ['tinyBuild'],
        releasedOn: '2026-10-29',
        reviewCount: 39956,
        description: '赛博朋克店铺经营模拟',
      },
      {
        appId: 2,
        name: '即将推出',
        developers: [],
        publishers: [],
        releasedOn: null,
        reviewCount: 0,
        description: null,
      },
    ]);
    expect(parseSteamSuggestions('{"response":{}}')).toEqual([]);
  });
});

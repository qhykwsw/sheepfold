import type {
  MiniGameChangeLog,
  MiniGameChart,
  MiniGameListingInput,
  MiniGamePlatform,
  MiniGameRankChange,
  MiniGameRankInput,
} from '@sheepfold/domain';
import { GRAVITY_RANK_URLS, miniGameIconUrl } from '@sheepfold/domain';
import { load } from 'cheerio';
import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import { httpGetText, type FetchContext } from '../../http';

type GravityPlatform = Exclude<MiniGamePlatform, 'taptap'>;

const CHART_TYPES: Record<GravityPlatform, Record<string, MiniGameChart>> = {
  wechat: {
    popularity: 'wechat:popular',
    bestseller: 'wechat:bestseller',
    most_played: 'wechat:most_played',
  },
  douyin: {
    popularity: 'douyin:popular',
    bestseller: 'douyin:bestseller',
    fresh_game: 'douyin:new',
    publisher_heat: 'douyin:publisher_heat',
  },
};

const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (typeof value === 'string' && value.trim() ? value.trim() : null));
const State = z.object({
  ranks: z.array(
    z.object({
      type: z.string(),
      title: z.string().nullish(),
      data: z.object({
        list: z.array(
          z.object({
            ranking: z.number(),
            stat_datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            change: z.union([z.number(), z.string()]).nullish(),
            app_info: z
              .object({
                mini_app_id: z.string().nullish(),
                app_name: z.string().nullish(),
                game_type_main_name: text,
                game_type_sub_name: text,
                publisher_name: text,
                icon_url: z.string().nullish().catch(null),
              })
              .nullish(),
          }),
        ),
      }),
    }),
  ),
});

function parseChange(value: number | string | null | undefined): MiniGameRankChange | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  if (value.includes('新')) return 'new';
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export interface GravityPage {
  listings: MiniGameListingInput[];
  ranks: MiniGameRankInput[];
  unknown: string[];
}

export function parseGravityPage(html: string, platform: GravityPlatform): GravityPage {
  const raw = load(html)('script#rank-initial-state').text();
  if (!raw) throw new SourceFetchError('invalid', '引力引擎的页面里没有榜单数据，可能改版了');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new SourceFetchError('invalid', '引力引擎的榜单数据不是 JSON');
  }
  const parsed = State.safeParse(json);
  if (!parsed.success) throw new SourceFetchError('invalid', '引力引擎的榜单数据结构变了');

  const listings = new Map<string, MiniGameListingInput>();
  const ranks: MiniGameRankInput[] = [];
  const unknown: string[] = [];
  for (const board of parsed.data.ranks) {
    const chart = CHART_TYPES[platform][board.type];
    if (!chart) {
      unknown.push(board.title ? `${board.type}（${board.title}）` : board.type);
      continue;
    }
    for (const row of board.data.list) {
      const info = row.app_info;
      const platformId = info?.mini_app_id?.trim();
      const name = info?.app_name?.trim();
      if (!info || !platformId || !name) continue;
      ranks.push({ chart, day: row.stat_datetime, platformId, rank: row.ranking });
      const listing = listings.get(platformId) ?? {
        platform,
        platformId,
        name,
        // 微信、抖音的小游戏没有网页，只能在 App 里打开
        url: null,
        // 引力引擎给的是发行商
        developer: info.publisher_name,
        releasedOn: null,
        tags: [info.game_type_main_name, info.game_type_sub_name].filter(
          (tag): tag is string => tag !== null,
        ),
        aiMade: false,
        iconUrl: miniGameIconUrl(info.icon_url),
        detail: { changes: {} as MiniGameChangeLog },
      };
      const change = parseChange(row.change);
      if (change !== null) {
        const changes = listing.detail.changes as MiniGameChangeLog;
        changes[chart] = { ...changes[chart], [row.stat_datetime]: change };
      }
      listings.set(platformId, listing);
    }
  }
  return { listings: [...listings.values()], ranks, unknown };
}

export async function fetchGravityRanks(
  platform: GravityPlatform,
  ctx: FetchContext,
): Promise<GravityPage> {
  return parseGravityPage(await httpGetText(GRAVITY_RANK_URLS[platform], ctx), platform);
}

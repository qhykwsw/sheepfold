import { shanghaiDay, type GameStatus } from '@sheepfold/domain';
import { load } from 'cheerio';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const STORE = 'https://store.steampowered.com';
const API = 'https://api.steampowered.com';

const HOME_TABS = [
  'tab_newreleases_content',
  'tab_topsellers_content',
  'tab_upcoming_content',
  'tab_trendingfree_content',
];
const HOME_REGIONS = ['us', 'cn'];
const SEARCH_FILTERS = ['popularnew', 'popularcomingsoon'];

export function parseHomeTabs(html: string): number[] {
  const $ = load(html);
  return HOME_TABS.flatMap((tab) =>
    $(`#${tab} [data-ds-appid]`)
      .map((_, el) => Number($(el).attr('data-ds-appid')))
      .get(),
  ).filter((id) => Number.isInteger(id) && id > 0);
}

const SearchResults = z.object({ items: z.array(z.object({ logo: z.string() })) });

/** 搜索榜只给名称和图片，appid 从图片地址里取 */
export function parseSearchResults(body: string): number[] {
  return SearchResults.parse(JSON.parse(body)).items.flatMap((item) => {
    const match = item.logo.match(/\/apps\/(\d+)\//);
    return match ? [Number(match[1])] : [];
  });
}

const ConcurrentRanks = z.object({
  response: z.object({ ranks: z.array(z.object({ appid: z.number().int() })) }),
});

export function parseConcurrentRanks(body: string): number[] {
  return ConcurrentRanks.parse(JSON.parse(body)).response.ranks.map((rank) => rank.appid);
}

export async function fetchSteamCandidates(ctx: FetchContext): Promise<number[]> {
  const ids = new Set<number>();
  const failures: string[] = [];
  const collect = async (label: string, run: () => Promise<number[]>) => {
    try {
      for (const id of await run()) ids.add(id);
    } catch (error) {
      failures.push(`${label}：${error instanceof Error ? error.message : String(error)}`);
    }
  };
  for (const cc of HOME_REGIONS) {
    await collect(`首页（${cc}）`, async () =>
      parseHomeTabs(await httpGetText(`${STORE}/?cc=${cc}&l=english`, ctx)),
    );
  }
  for (const filter of SEARCH_FILTERS) {
    await collect(`搜索榜 ${filter}`, async () =>
      parseSearchResults(
        await httpGetText(
          `${STORE}/search/results/?filter=${filter}&json=1&count=100&start=0&cc=us&l=english`,
          ctx,
        ),
      ),
    );
  }
  await collect('实时在线 Top 100', async () =>
    parseConcurrentRanks(
      await httpGetText(`${API}/ISteamChartsService/GetGamesByConcurrentPlayers/v1/`, ctx),
    ),
  );
  if (ids.size === 0)
    throw new SourceFetchError('invalid', `Steam 榜单都没取到：${failures.join('；')}`);
  return [...ids];
}

const AppData = z.object({
  type: z.string(),
  name: z.string(),
  steam_appid: z.number().int(),
  developers: z.array(z.string()).default([]),
  publishers: z.array(z.string()).default([]),
  genres: z.array(z.object({ description: z.string() })).default([]),
  release_date: z.object({ coming_soon: z.boolean(), date: z.string() }).nullish(),
  header_image: z.string().nullish(),
  short_description: z.string().nullish(),
  fullgame: z.object({ appid: z.coerce.number().int() }).nullish(),
  demos: z.array(z.object({ appid: z.coerce.number().int() })).nullish(),
});
const AppDetails = z.record(
  z.string(),
  z.object({ success: z.boolean(), data: AppData.optional() }),
);

export interface SteamApp {
  appId: number;
  type: string;
  name: string;
  nameZh: string | null;
  fullGameAppId: number | null;
  demoAppIds: number[];
  developers: string[];
  publishers: string[];
  genres: string[];
  status: GameStatus;
  releaseDate: string | null;
  releasedOn: string | null;
  imageUrl: string | null;
  description: string | null;
}

function parseAppData(body: string, appId: number) {
  const entry = AppDetails.parse(JSON.parse(body))[String(appId)];
  return entry?.success && entry.data ? entry.data : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseReleaseDay(text: string | null | undefined): string | null {
  const match =
    text?.trim().match(/^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})$/) ??
    text?.trim().match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*,? (\d{4})$/);
  if (!match) return null;
  const [month, day] = /^\d/.test(match[1]!) ? [match[2]!, match[1]!] : [match[1]!, match[2]!];
  const index = MONTHS.indexOf(month.toLowerCase());
  if (index < 0) return null;
  return `${match[3]}-${String(index + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function parseSteamApp(
  english: string,
  chinese: string | null,
  appId: number,
): SteamApp | null {
  const data = parseAppData(english, appId);
  if (!data) return null;
  const zh = chinese ? parseAppData(chinese, appId) : null;
  const nameZh = zh && zh.name.trim() !== data.name.trim() ? zh.name.trim() : null;
  const demoAppIds = (data.demos ?? []).map((d) => d.appid);
  const comingSoon = data.release_date?.coming_soon ?? false;
  return {
    appId: data.steam_appid,
    type: data.type,
    name: data.name.trim(),
    nameZh,
    fullGameAppId: data.fullgame?.appid ?? null,
    demoAppIds,
    developers: data.developers,
    publishers: data.publishers,
    genres: data.genres.map((g) => g.description),
    status: !comingSoon ? 'released' : demoAppIds.length > 0 ? 'demo' : 'upcoming',
    releaseDate: data.release_date?.date || null,
    releasedOn: parseReleaseDay(data.release_date?.date),
    imageUrl: data.header_image ?? null,
    description: data.short_description?.trim() || null,
  };
}

export async function fetchSteamApp(appId: number, ctx: FetchContext): Promise<SteamApp | null> {
  const url = (lang: string) => `${STORE}/api/appdetails?appids=${appId}&cc=us&l=${lang}`;
  const english = await httpGetText(url('english'), ctx);
  if (!parseAppData(english, appId)) return null;
  return parseSteamApp(english, await httpGetText(url('schinese'), ctx), appId);
}

const CurrentPlayers = z.object({
  response: z.object({ result: z.number().int(), player_count: z.number().int().optional() }),
});

export async function fetchCurrentPlayers(
  appId: number,
  ctx: FetchContext,
): Promise<number | null> {
  let body: string;
  try {
    body = await httpGetText(
      `${API}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appId}`,
      ctx,
    );
  } catch (error) {
    if (error instanceof SourceFetchError && error.message.startsWith('HTTP 404')) return null;
    throw error;
  }
  const { response } = CurrentPlayers.parse(JSON.parse(body));
  return response.result === 1 ? (response.player_count ?? null) : null;
}

// 取 groupDetails 里的成员数，第三方的关注数与它一致
export function parseFollowers(xml: string): number | null {
  const details = xml.match(/<groupDetails>[\s\S]*?<\/groupDetails>/)?.[0] ?? '';
  const count = details.match(/<memberCount>(\d+)<\/memberCount>/)?.[1];
  return count ? Number(count) : null;
}

export async function fetchFollowers(appId: number, ctx: FetchContext): Promise<number | null> {
  return parseFollowers(
    await httpGetText(`https://steamcommunity.com/games/${appId}/memberslistxml/?xml=1`, ctx),
  );
}

const Named = z.object({ name: z.string() });
const SuggestionItem = z.object({
  appid: z.number().int().optional(),
  /** 0 是游戏，其余（Demo、DLC、原声等）不要 */
  type: z.number().int().optional(),
  name: z.string().optional(),
  basic_info: z
    .object({
      short_description: z.string().nullish(),
      developers: z.array(Named).default([]),
      publishers: z.array(Named).default([]),
    })
    .nullish(),
  release: z
    .object({ steam_release_date: z.number().nullish(), is_coming_soon: z.boolean().nullish() })
    .nullish(),
  reviews: z
    .object({ summary_filtered: z.object({ review_count: z.number().int() }).nullish() })
    .nullish(),
});
const Suggestions = z.object({
  response: z
    .object({ store_items: z.array(SuggestionItem).default([]) })
    .default({ store_items: [] }),
});

export interface SteamSuggestion {
  appId: number;
  name: string;
  developers: string[];
  publishers: string[];
  releasedOn: string | null;
  reviewCount: number;
  description: string | null;
}

export function parseSteamSuggestions(body: string): SteamSuggestion[] {
  return Suggestions.parse(JSON.parse(body)).response.store_items.flatMap((item) => {
    if (!item.appid || !item.name || (item.type ?? 0) !== 0) return [];
    const released = item.release?.is_coming_soon ? null : item.release?.steam_release_date;
    return [
      {
        appId: item.appid,
        name: item.name.trim(),
        developers: item.basic_info?.developers.map((d) => d.name) ?? [],
        publishers: item.basic_info?.publishers.map((p) => p.name) ?? [],
        releasedOn: released ? shanghaiDay(new Date(released * 1000)) : null,
        reviewCount: item.reviews?.summary_filtered?.review_count ?? 0,
        description: item.basic_info?.short_description?.trim() || null,
      },
    ];
  });
}

// 英文环境搜不到中文名，所以中文名在简体中文环境下搜、英文名在英文环境下搜
export async function searchSteamSuggestions(
  term: string,
  ctx: FetchContext,
): Promise<SteamSuggestion[]> {
  const chinese = /\p{Script=Han}/u.test(term);
  const input = {
    search_term: term,
    max_results: 10,
    context: chinese
      ? { language: 'schinese', country_code: 'CN', steam_realm: 1 }
      : { language: 'english', country_code: 'US', steam_realm: 1 },
    filters: { type_filters: { include_games: true } },
    data_request: { include_basic_info: true, include_release: true, include_reviews: true },
  };
  return parseSteamSuggestions(
    await httpGetText(
      `${API}/IStoreQueryService/SearchSuggestions/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`,
      ctx,
    ),
  );
}

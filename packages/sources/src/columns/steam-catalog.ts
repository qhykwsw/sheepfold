import {
  gameNameKeys,
  STEAM_MIN_REVIEWS_FOR_RATING,
  STEAM_TAG_COUNT,
  type SteamCatalogApp,
  type SteamPlatform,
} from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const API = 'https://api.steampowered.com';

/** 每页最多 1000 条，传更大也只回 1000 */
const PAGE_SIZE = 1000;
// 按偏移分页，抓取途中有游戏下架会让后面的页前移，重叠一段免得漏掉
const PAGE_OVERLAP = 20;
// sort 是未公开的枚举，只有 2 是按 appid 升序
const SORT_BY_APPID = 2;
// GetItems 一次传的 appid 数受 URL 长度限制
const ITEMS_BATCH = 200;
// 接口的限流上限没摸到，不要再缩短
const MIN_INTERVAL_MS = 1_000;
// 随机有约 1/5 的请求要一分钟上下才传完，换个连接重试多半就快了，所以第一次等得短、重试时放宽
const FIRST_TIMEOUT_MS = 20_000;
const RETRY_TIMEOUT_MS = 90_000;
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 300_000, 600_000];

const CONTEXTS = {
  cn: { language: 'schinese', country_code: 'CN', steam_realm: 1 },
  us: { language: 'english', country_code: 'US', steam_realm: 1 },
} as const;
type Region = keyof typeof CONTEXTS;

const DETAIL_REQUEST = {
  include_basic_info: true,
  include_release: true,
  include_reviews: true,
  include_tag_count: STEAM_TAG_COUNT,
  include_platforms: true,
};

const Names = z.array(z.object({ name: z.string() })).optional();

const StoreItem = z.object({
  // 少数是旧 id，appid 才是商店页用的那个
  id: z.number().int().optional(),
  appid: z.number().int(),
  name: z.string().optional(),
  is_free: z.boolean().optional(),
  is_early_access: z.boolean().optional(),
  is_coming_soon: z.boolean().optional(),
  related_items: z.object({ parent_appid: z.number().int().optional() }).optional(),
  tagids: z.array(z.number().int()).optional(),
  reviews: z
    .object({
      summary_filtered: z
        .object({
          review_count: z.number().int().optional(),
          percent_positive: z.number().optional(),
        })
        .optional(),
    })
    .optional(),
  basic_info: z.object({ developers: Names, publishers: Names }).optional(),
  release: z
    .object({
      steam_release_date: z.number().optional(),
      is_coming_soon: z.boolean().optional(),
      is_early_access: z.boolean().optional(),
      custom_release_date_message: z.string().optional(),
      coming_soon_display: z.string().optional(),
    })
    .optional(),
  platforms: z
    .object({
      windows: z.boolean().optional(),
      mac: z.boolean().optional(),
      steamos_linux: z.boolean().optional(),
      steam_deck_compat_category: z.number().optional(),
    })
    .optional(),
  best_purchase_option: z
    .object({
      final_price_in_cents: z.coerce.number().int().optional(),
      discount_pct: z.number().optional(),
    })
    .optional(),
});
type StoreItem = z.infer<typeof StoreItem>;
const listedId = (item: StoreItem) => item.id ?? item.appid;

const QueryPage = z.object({
  response: z.object({
    metadata: z.object({ total_matching_records: z.number().int() }),
    store_items: z.array(StoreItem).default([]),
  }),
});

const ItemsPage = z.object({
  response: z.object({ store_items: z.array(StoreItem).default([]) }),
});

const TagList = z.object({
  response: z.object({ tags: z.array(z.object({ tagid: z.number().int(), name: z.string() })) }),
});

interface RegionGame {
  appId: number;
  name: string;
  developers: string[];
  publishers: string[];
  tagIds: number[];
  releasedOn: string | null;
  releaseText: string | null;
  comingSoon: boolean;
  earlyAccess: boolean;
  reviewCount: number;
  reviewPositive: number | null;
  platforms: SteamPlatform[];
  price: number | null;
  discountPct: number;
}

// 商店按太平洋时间显示发售日，国区商店也是
const PACIFIC_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const QUARTERS = ['一', '二', '三', '四'];

function releaseOf(item: StoreItem): Pick<RegionGame, 'releasedOn' | 'releaseText' | 'comingSoon'> {
  const release = item.release ?? {};
  const comingSoon = item.is_coming_soon ?? release.is_coming_soon ?? false;
  const day = release.steam_release_date
    ? PACIFIC_DAY.format(new Date(release.steam_release_date * 1000))
    : null;
  if (!comingSoon) return { comingSoon, releasedOn: day, releaseText: null };
  const [year, month] = day?.split('-').map(Number) ?? [];
  const custom = release.custom_release_date_message?.trim() || null;
  switch (release.coming_soon_display) {
    case 'text_comingsoon':
      return { comingSoon, releasedOn: null, releaseText: '即将推出' };
    case 'text_tba':
      return { comingSoon, releasedOn: null, releaseText: '即将宣布' };
    case 'date_year':
      if (year) return { comingSoon, releasedOn: null, releaseText: `${year} 年` };
      break;
    case 'date_quarter':
      if (year && month)
        return {
          comingSoon,
          releasedOn: null,
          releaseText: `${year} 年第${QUARTERS[Math.ceil(month / 3) - 1]}季度`,
        };
      break;
    case 'date_month':
      if (year && month)
        return { comingSoon, releasedOn: null, releaseText: `${year} 年 ${month} 月` };
      break;
  }
  return custom
    ? { comingSoon, releasedOn: null, releaseText: custom }
    : { comingSoon, releasedOn: day, releaseText: null };
}

const uniqueNames = (list: { name: string }[] | undefined) => [
  ...new Set((list ?? []).map((entry) => entry.name.trim()).filter(Boolean)),
];

function toRegionGame(item: StoreItem): RegionGame | null {
  const name = item.name?.trim();
  if (!name) return null;
  const summary = item.reviews?.summary_filtered;
  const reviewCount = summary?.review_count ?? 0;
  const platforms = item.platforms ?? {};
  const purchase = item.best_purchase_option;
  return {
    appId: item.appid,
    name,
    developers: uniqueNames(item.basic_info?.developers),
    publishers: uniqueNames(item.basic_info?.publishers),
    tagIds: item.tagids ?? [],
    ...releaseOf(item),
    earlyAccess: item.is_early_access ?? item.release?.is_early_access ?? false,
    reviewCount,
    reviewPositive:
      reviewCount >= STEAM_MIN_REVIEWS_FOR_RATING && summary?.percent_positive !== undefined
        ? Math.round(summary.percent_positive)
        : null,
    platforms: [
      ...(platforms.windows ? (['windows'] as const) : []),
      ...(platforms.mac ? (['mac'] as const) : []),
      ...(platforms.steamos_linux ? (['linux'] as const) : []),
      // 2 是可玩，3 是已验证
      ...((platforms.steam_deck_compat_category ?? 0) >= 2 ? (['steamdeck'] as const) : []),
    ],
    price: item.is_free ? 0 : (purchase?.final_price_in_cents ?? null),
    discountPct: item.is_free ? 0 : Math.round(purchase?.discount_pct ?? 0),
  };
}

export interface SteamCatalogFetchOptions {
  minIntervalMs?: number;
  retryDelaysMs?: readonly number[];
  pageSize?: number;
  pageOverlap?: number;
  onProgress?: (progress: SteamCatalogProgress) => void;
  onRetry?: (retry: { attempt: number; delayMs: number; message: string }) => void;
}

export interface SteamCatalogProgress {
  pass: string;
  pages: number;
  items: number;
  total: number;
  requests: number;
  retries: number;
  done: boolean;
}

const PROGRESS_EVERY = 20;

export interface SteamCatalogFetchStats {
  requests: number;
  retries: number;
  cnGames: number;
  usOnlyGames: number;
  demos: number;
  demosMerged: number;
  pageGaps: number;
}

class Requester {
  requests = 0;
  retries = 0;
  private lastStart = 0;

  constructor(
    private readonly ctx: FetchContext,
    private readonly minIntervalMs: number,
    private readonly retryDelaysMs: readonly number[],
    private readonly onRetry?: SteamCatalogFetchOptions['onRetry'],
  ) {}

  private timeoutMs(attempt: number): number {
    if (this.ctx.timeoutMs !== undefined) return this.ctx.timeoutMs;
    return attempt === 0 ? FIRST_TIMEOUT_MS : RETRY_TIMEOUT_MS;
  }

  // 传输中断会得到半截 JSON，所以解析失败也重试
  async get<T>(url: string, parse: (body: string) => T): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      const wait = this.lastStart + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastStart = Date.now();
      this.requests += 1;
      try {
        return parse(await httpGetText(url, { ...this.ctx, timeoutMs: this.timeoutMs(attempt) }));
      } catch (error) {
        const delay = this.retryDelaysMs[attempt];
        if (delay === undefined || !retryable(error)) throw error;
        this.retries += 1;
        this.onRetry?.({
          attempt: attempt + 1,
          delayMs: delay,
          message: error instanceof Error ? error.message : String(error),
        });
        await sleep(delay);
      }
    }
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryable(error: unknown): boolean {
  if (!(error instanceof SourceFetchError) || error.kind !== 'http') return true;
  const status = Number(error.message.match(/^HTTP (\d{3})/)?.[1]);
  return !(status >= 400 && status < 500 && status !== 429);
}

const serviceUrl = (method: string, input: unknown) =>
  `${API}/${method}/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;

interface QueryPass {
  label: string;
  region: Region;
  typeFilters: Record<string, boolean>;
  dataRequest: Record<string, unknown>;
}

async function queryAll(
  requester: Requester,
  pass: QueryPass,
  paging: { size: number; overlap: number },
  onItems: (items: StoreItem[]) => void,
  onProgress?: SteamCatalogFetchOptions['onProgress'],
): Promise<{ pageGaps: number }> {
  let start = 0;
  let lastId = -1;
  let collected = 0;
  let total = 0;
  let pageGaps = 0;
  let pages = 0;
  const report = (done: boolean) =>
    onProgress?.({
      pass: pass.label,
      pages,
      items: collected,
      total,
      requests: requester.requests,
      retries: requester.retries,
      done,
    });
  for (;;) {
    const input = {
      query: {
        start,
        count: paging.size,
        sort: SORT_BY_APPID,
        filters: { type_filters: pass.typeFilters },
      },
      context: CONTEXTS[pass.region],
      data_request: pass.dataRequest,
    };
    const pageStart = start;
    let page: { total: number; items: StoreItem[] };
    try {
      page = await requester.get(serviceUrl('IStoreQueryService/Query', input), (body) => {
        const { response } = QueryPage.parse(JSON.parse(body));
        const items = response.store_items.toSorted((a, b) => listedId(a) - listedId(b));
        const total = response.metadata.total_matching_records;
        if (items.length < paging.size && pageStart + items.length < total - paging.overlap)
          throw new SourceFetchError(
            'invalid',
            `只返回了 ${items.length} 条，总数 ${total} 还没翻完`,
          );
        return { total, items };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new SourceFetchError(
        error instanceof SourceFetchError ? error.kind : 'invalid',
        `Steam 游戏库：${pass.label}在 start=${pageStart} 处失败：${message}`,
        { cause: error },
      );
    }
    total = page.total;
    const first = page.items[0];
    if (pageStart > 0 && first && listedId(first) > lastId) pageGaps += 1;
    const fresh = page.items.filter((item) => listedId(item) > lastId);
    collected += fresh.length;
    onItems(fresh);
    const last = page.items.at(-1);
    if (last) lastId = Math.max(lastId, listedId(last));
    pages += 1;
    if (page.items.length < paging.size) break;
    if (pages % PROGRESS_EVERY === 0) report(false);
    start += paging.size - paging.overlap;
  }
  report(true);
  // 数量对不上算整遍失败，免得把漏抓的游戏当成下架
  if (collected < total - Math.max(100, total * 0.002)) {
    throw new SourceFetchError(
      'invalid',
      `Steam 游戏库：${pass.label}只收到 ${collected} 条，接口给的总数是 ${total}`,
    );
  }
  return { pageGaps };
}

const parseTagList = (body: string) =>
  new Map(TagList.parse(JSON.parse(body)).response.tags.map((tag) => [tag.tagid, tag.name]));

export async function fetchSteamCatalog(
  ctx: FetchContext,
  options: SteamCatalogFetchOptions = {},
): Promise<{ apps: SteamCatalogApp[]; stats: SteamCatalogFetchStats }> {
  const requester = new Requester(
    ctx,
    options.minIntervalMs ?? MIN_INTERVAL_MS,
    options.retryDelaysMs ?? RETRY_DELAYS_MS,
    options.onRetry,
  );
  const paging = {
    size: options.pageSize ?? PAGE_SIZE,
    overlap: options.pageOverlap ?? PAGE_OVERLAP,
  };
  let pageGaps = 0;
  const run = async (pass: QueryPass, onItems: (items: StoreItem[]) => void) => {
    pageGaps += (await queryAll(requester, pass, paging, onItems, options.onProgress)).pageGaps;
  };

  const tagNames = await requester.get(
    `${API}/IStoreService/GetTagList/v1/?language=schinese`,
    parseTagList,
  );

  const cn = new Map<number, RegionGame>();
  await run(
    {
      label: '国区游戏',
      region: 'cn',
      typeFilters: { include_games: true },
      dataRequest: DETAIL_REQUEST,
    },
    (items) => {
      for (const item of items) {
        const game = toRegionGame(item);
        if (game) cn.set(game.appId, game);
      }
    },
  );

  const usOfCn = new Map<number, { name: string; price: number | null }>();
  const usOnly = new Map<number, RegionGame>();
  await run(
    {
      label: '美区游戏',
      region: 'us',
      typeFilters: { include_games: true },
      dataRequest: DETAIL_REQUEST,
    },
    (items) => {
      for (const item of items) {
        const game = toRegionGame(item);
        if (!game) continue;
        if (cn.has(game.appId)) usOfCn.set(game.appId, { name: game.name, price: game.price });
        else usOnly.set(game.appId, game);
      }
    },
  );

  const englishNames = new Map<number, string>();
  const missing = [...cn.keys()].filter((appId) => !usOfCn.has(appId));
  for (let start = 0; start < missing.length; start += ITEMS_BATCH) {
    const input = {
      ids: missing.slice(start, start + ITEMS_BATCH).map((appid) => ({ appid })),
      context: { ...CONTEXTS.us, country_code: CONTEXTS.cn.country_code },
      data_request: {},
    };
    const items = await requester.get(
      serviceUrl('IStoreBrowseService/GetItems', input),
      (body) => ItemsPage.parse(JSON.parse(body)).response.store_items,
    );
    for (const item of items) {
      const name = item.name?.trim();
      if (name) englishNames.set(item.appid, name);
    }
  }

  const demosOf = new Map<number, number[]>();
  let demos = 0;
  await run(
    { label: 'Demo', region: 'us', typeFilters: { include_demos: true }, dataRequest: {} },
    (items) => {
      for (const item of items) {
        demos += 1;
        const parent = item.related_items?.parent_appid;
        if (parent === undefined) continue;
        demosOf.set(parent, [...(demosOf.get(parent) ?? []), item.appid]);
      }
    },
  );

  let demosMerged = 0;
  const toApp = (
    game: RegionGame,
    region: Pick<SteamCatalogApp, 'nameEn' | 'priceCny' | 'priceUsd' | 'cnAvailable'>,
  ): SteamCatalogApp => {
    const demoAppIds = demosOf.get(game.appId) ?? [];
    demosMerged += demoAppIds.length;
    return {
      appId: game.appId,
      name: game.name,
      nameEn: region.nameEn,
      nameKeys: gameNameKeys(game.name, region.nameEn),
      developers: game.developers,
      publishers: game.publishers,
      tags: game.tagIds.flatMap((id) => {
        const name = tagNames.get(id);
        return name ? [name] : [];
      }),
      releasedOn: game.releasedOn,
      releaseText: game.releaseText,
      comingSoon: game.comingSoon,
      earlyAccess: game.earlyAccess,
      reviewCount: game.reviewCount,
      reviewPositive: game.reviewPositive,
      platforms: game.platforms,
      priceCny: region.priceCny,
      priceUsd: region.priceUsd,
      discountPct: game.discountPct,
      cnAvailable: region.cnAvailable,
      demoAppIds,
    };
  };
  const apps = [
    ...[...cn.values()].map((game) => {
      const us = usOfCn.get(game.appId);
      return toApp(game, {
        nameEn: us?.name ?? englishNames.get(game.appId) ?? null,
        priceCny: game.price,
        priceUsd: us?.price ?? null,
        cnAvailable: true,
      });
    }),
    ...[...usOnly.values()].map((game) =>
      toApp(game, { nameEn: game.name, priceCny: null, priceUsd: game.price, cnAvailable: false }),
    ),
  ].sort((a, b) => a.appId - b.appId);

  return {
    apps,
    stats: {
      requests: requester.requests,
      retries: requester.retries,
      cnGames: cn.size,
      usOnlyGames: usOnly.size,
      demos,
      demosMerged,
      pageGaps,
    },
  };
}

import {
  listMiniGamesWithDeveloper,
  saveMiniGameListings,
  saveMiniGameRanks,
  saveMiniGameSamples,
  type Database,
} from '@sheepfold/db';
import { shanghaiDay, type MiniGameListingInput, type MiniGameRankInput } from '@sheepfold/domain';
import type { MiniGamesJob } from '@sheepfold/queue';
import type { FetchContext } from '@sheepfold/sources';
import { fetchGravityRanks } from '@sheepfold/sources/columns';
import type { Logger } from 'pino';
import type { TaptapChart, TaptapChartEntry, TaptapSource } from './private';

export interface MiniGameDeps {
  db: Database;
  logger: Logger;
  ctx: FetchContext;
  taptap: TaptapSource | null;
  now?: () => Date;
  pauseMs?: number;
}

export async function refreshMiniGames(
  deps: MiniGameDeps,
  task: MiniGamesJob['task'],
): Promise<void> {
  if (task === 'taptap') await refreshTaptap(deps);
  else await refreshGravity(deps);
}

async function refreshTaptap(deps: MiniGameDeps): Promise<void> {
  if (!deps.taptap) {
    deps.logger.warn('没有私有部分，不抓 TapTap 的榜单');
    return;
  }
  const now = deps.now?.() ?? new Date();
  const day = shanghaiDay(now);
  const client = deps.taptap.createClient(deps.ctx, { pauseMs: deps.pauseMs });
  const charts: { chart: TaptapChart; entries: TaptapChartEntry[] }[] = [];
  let seen = 0;
  for (const chart of deps.taptap.charts) {
    try {
      const result = await client.fetchChart(chart);
      charts.push(result);
      seen += result.seen;
    } catch (error) {
      deps.logger.warn({ chart, err: error }, 'TapTap 榜单抓取失败，这一轮停在这里');
      break;
    }
  }
  if (charts.length === 0) return;

  const entries = charts.flatMap((chart) => chart.entries);
  const listings = new Map<string, MiniGameListingInput>();
  for (const entry of entries) listings.set(entry.listing.platformId, entry.listing);
  const ids = [...listings.keys()];
  const known = await listMiniGamesWithDeveloper(deps.db, 'taptap', ids);
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length > 0) {
    try {
      const developers = await client.fetchDevelopers(missing);
      for (const [id, developer] of developers) {
        const listing = listings.get(id);
        if (listing) listing.developer = developer;
      }
    } catch (error) {
      deps.logger.warn({ err: error }, 'TapTap 开发商查询失败，下一轮再补');
    }
  }

  const saved = await saveMiniGameListings(deps.db, [...listings.values()], now);
  await saveMiniGameRanks(
    deps.db,
    charts.flatMap(({ chart, entries: list }) =>
      list.map((entry) => ({ chart, day, platformId: entry.listing.platformId, rank: entry.rank })),
    ),
    now,
  );
  await saveMiniGameSamples(
    deps.db,
    day,
    'taptap',
    entries.map((entry) => entry.sample),
  );
  deps.logger.info(
    {
      charts: charts.length,
      seen,
      miniGames: listings.size,
      aiMade: [...listings.values()].filter((listing) => listing.aiMade).length,
      added: saved.added,
      linked: saved.linked,
      requests: client.requests,
    },
    'TapTap 小游戏榜单已更新',
  );
}

async function refreshGravity(deps: MiniGameDeps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  for (const platform of ['wechat', 'douyin'] as const) {
    let page;
    try {
      page = await fetchGravityRanks(platform, deps.ctx);
    } catch (error) {
      deps.logger.warn({ platform, err: error }, '引力引擎榜单抓取失败');
      continue;
    }
    if (page.unknown.length > 0) {
      deps.logger.warn({ platform, unknown: page.unknown }, '引力引擎页面上有不认识的榜，没有收');
    }
    const saved = await saveMiniGameListings(deps.db, page.listings, now);
    const ranks: MiniGameRankInput[] = page.ranks;
    await saveMiniGameRanks(deps.db, ranks, now);
    deps.logger.info(
      {
        platform,
        ranks: ranks.length,
        games: page.listings.length,
        days: [...new Set(ranks.map((rank) => rank.day))],
        added: saved.added,
        linked: saved.linked,
      },
      '小游戏官方榜单已更新',
    );
  }
}

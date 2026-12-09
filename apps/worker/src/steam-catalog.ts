import { shanghaiDay } from '@sheepfold/domain';
import { saveSteamCatalog, type Database, type SteamCatalogSaveResult } from '@sheepfold/db';
import type { FetchContext } from '@sheepfold/sources';
import {
  fetchSteamCatalog,
  type SteamCatalogFetchOptions,
  type SteamCatalogFetchStats,
} from '@sheepfold/sources/columns';
import type { Logger } from 'pino';

export interface SteamCatalogDeps {
  db: Database;
  logger: Logger;
  ctx: FetchContext;
  now?: () => Date;
  fetchOptions?: SteamCatalogFetchOptions;
}

export type SteamCatalogSummary = SteamCatalogSaveResult &
  SteamCatalogFetchStats & { games: number; seconds: number };

export async function refreshSteamCatalog(deps: SteamCatalogDeps): Promise<SteamCatalogSummary> {
  const { db, ctx } = deps;
  const log = deps.logger.child({ column: 'steam-catalog' });
  const startedAt = Date.now();
  const { apps, stats } = await fetchSteamCatalog(ctx, {
    onProgress: (progress) =>
      log.info(progress, progress.done ? 'Steam 游戏库：一遍翻完' : 'Steam 游戏库：翻页中'),
    onRetry: (retry) => log.warn(retry, 'Steam 游戏库：请求失败，稍后重试'),
    ...deps.fetchOptions,
  });
  const fetchedMs = Date.now() - startedAt;
  // 抓取要一两个小时，日期按抓完的时候算
  const day = shanghaiDay(deps.now?.() ?? new Date());
  const saved = await saveSteamCatalog(db, apps, day);
  if (saved.removalSkipped) {
    log.warn(
      { games: apps.length, activeBefore: saved.activeBefore },
      'Steam 游戏库这次抓到的比库里在架的少了太多，没有标下架',
    );
  }
  const summary = {
    games: apps.length,
    ...stats,
    ...saved,
    seconds: Math.round((Date.now() - startedAt) / 1000),
  };
  log.info({ ...summary, fetchSeconds: Math.round(fetchedMs / 1000) }, 'Steam 游戏库已更新');
  return summary;
}

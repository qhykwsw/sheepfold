import {
  listEarningsDocumentUrls,
  listEarningsListings,
  listMobileGamesMissingInfo,
  saveArenaLeaderboard,
  saveCalendarEntries,
  saveCompetitions,
  saveEarningsReport,
  saveGiveaways,
  saveLlmBenchmarks,
  saveMobileChart,
  saveMobileGames,
  type Database,
  listDomains,
} from '@sheepfold/db';
import {
  AA_MEDIA_ARENAS,
  ARENAS,
  columnDomains,
  COMPETITION_PLATFORMS,
  shanghaiDay,
  verifyEarnings,
  type EarningsListing,
} from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import type { ColumnJob } from '@sheepfold/queue';
import type { FetchContext } from '@sheepfold/sources';
import {
  fetchAaLlms,
  fetchAaMedia,
  fetchAppleGrossingChart,
  fetchArenaLeaderboard,
  fetchCompetitions,
  fetchEarnings,
  fetchEarningsFilings,
  fetchGiveaways,
  fetchLicenseBatches,
  lookupAppleApps,
} from '@sheepfold/sources/columns';
import type { Logger } from 'pino';

// 比更新间隔宽得多，某次没读成的后面几次还能补上
const EARNINGS_LOOKBACK_DAYS = 5;
const MOBILE_LOOKUP_LIMIT = 500;

export interface ColumnDeps {
  db: Database;
  logger: Logger;
  ctx: FetchContext;
  llm?: Pick<Llm, 'extractEarnings'>;
  aaApiKey?: string | undefined;
  now?: () => Date;
}

export async function refreshColumn(
  deps: ColumnDeps,
  column: ColumnJob['column'],
  sinceDays?: number,
): Promise<void> {
  const now = deps.now?.() ?? new Date();
  switch (column) {
    case 'rankings': {
      let added = 0;
      for (const arena of ARENAS) {
        try {
          added += await saveArenaLeaderboard(
            deps.db,
            await fetchArenaLeaderboard(arena, deps.ctx),
          );
        } catch (error) {
          deps.logger.warn({ arena, err: error }, '模型排行更新失败');
        }
      }
      deps.logger.info({ added }, '模型排行已更新');
      if (deps.aaApiKey) await refreshArtificialAnalysis(deps, deps.aaApiKey, shanghaiDay(now));
      return;
    }
    case 'competitions': {
      let added = 0;
      let seen = 0;
      for (const platform of COMPETITION_PLATFORMS) {
        try {
          const list = await fetchCompetitions(platform, deps.ctx, now);
          added += (await saveCompetitions(deps.db, list, now, true)).added;
          seen += list.length;
        } catch (error) {
          deps.logger.warn({ platform, err: error }, 'AI 比赛平台抓取失败');
        }
      }
      deps.logger.info({ seen, added }, 'AI 比赛已更新');
      return;
    }
    case 'mobile_revenue': {
      const { games, ranks } = await fetchAppleGrossingChart(deps.ctx);
      await saveMobileChart(deps.db, shanghaiDay(now), games, ranks);
      const missing = await listMobileGamesMissingInfo(deps.db, MOBILE_LOOKUP_LIMIT);
      if (missing.length > 0)
        await saveMobileGames(deps.db, await lookupAppleApps(missing, deps.ctx));
      deps.logger.info({ ranks: ranks.length, looked: missing.length }, '畅销榜已更新');
      return;
    }
    case 'giveaways': {
      const { epic, gamerpower } = await fetchGiveaways(deps.ctx);
      await saveGiveaways(deps.db, 'epic', epic, now);
      await saveGiveaways(deps.db, 'gamerpower', gamerpower, now);
      deps.logger.info({ epic: epic.length, gamerpower: gamerpower.length }, '喜加一已更新');
      return;
    }
    case 'licenses': {
      const batches = await fetchLicenseBatches(deps.ctx);
      await saveCalendarEntries(deps.db, 'license_batch', 'nppa', batches, shanghaiDay(now));
      deps.logger.info({ batches: batches.length }, '版号批次已更新');
      return;
    }
    case 'earnings': {
      const today = shanghaiDay(now);
      const active = new Set((await listDomains(deps.db)).map((d) => d.slug));
      const listings = await listEarningsListings(
        deps.db,
        columnDomains('earnings').filter((slug) => active.has(slug)),
      );
      try {
        const entries = await fetchEarnings(deps.ctx, today, listings);
        for (const source of ['cninfo', 'nasdaq']) {
          await saveCalendarEntries(
            deps.db,
            'earnings',
            source,
            entries.filter((e) => e.source === source),
            today,
          );
        }
        deps.logger.info({ entries: entries.length }, '财报披露日期已更新');
      } catch (error) {
        deps.logger.warn({ err: error }, '财报披露日期更新失败');
      }
      const since = new Date(now.getTime() - (sinceDays ?? EARNINGS_LOOKBACK_DAYS) * 86_400_000);
      const totals = { added: 0, merged: 0, rejected: 0 };
      for (const listing of listings) {
        try {
          const result = await refreshEarningsReports(deps, listing, since);
          totals.added += result.added;
          totals.merged += result.merged;
          totals.rejected += result.rejected;
        } catch (error) {
          deps.logger.warn(
            { company: listing.company, market: listing.market, err: error },
            '财报更新失败',
          );
        }
      }
      deps.logger.info(totals, '财报已更新');
      return;
    }
  }
}

// Artificial Analysis 免费档每天限 100 次请求
async function refreshArtificialAnalysis(deps: ColumnDeps, apiKey: string, day: string) {
  try {
    const benchmarks = await fetchAaLlms(deps.ctx, apiKey, day);
    await saveLlmBenchmarks(deps.db, benchmarks);
    deps.logger.info({ models: benchmarks.length }, 'Artificial Analysis 大模型评测已更新');
  } catch (error) {
    deps.logger.warn({ err: error }, 'Artificial Analysis 大模型评测更新失败');
  }
  for (const arena of AA_MEDIA_ARENAS) {
    try {
      await saveArenaLeaderboard(deps.db, await fetchAaMedia(arena, deps.ctx, apiKey, day));
    } catch (error) {
      deps.logger.warn({ arena, err: error }, 'Artificial Analysis 媒体榜单更新失败');
    }
  }
}

async function refreshEarningsReports(deps: ColumnDeps, listing: EarningsListing, since: Date) {
  const totals = { added: 0, merged: 0, rejected: 0 };
  if (!deps.llm) return totals;
  const known = await listEarningsDocumentUrls(deps.db, listing.company);
  const filings = (await fetchEarningsFilings(listing, deps.ctx, since))
    .filter((filing) => !known.has(filing.url))
    .sort((a, b) => a.disclosedAt.getTime() - b.disclosedAt.getTime());
  for (const filing of filings) {
    const disclosedOn = shanghaiDay(filing.disclosedAt);
    let extracted;
    try {
      extracted = await deps.llm.extractEarnings({
        company: listing.name,
        segment: listing.segment ?? null,
        title: filing.title,
        disclosedOn,
        text: filing.text,
      });
    } catch (error) {
      deps.logger.warn({ company: listing.company, url: filing.url, err: error }, '财报没读成');
      continue;
    }
    const facts = verifyEarnings(extracted, filing.text, filing.disclosedAt);
    if (!facts) {
      totals.rejected += 1;
      deps.logger.info({ company: listing.company, url: filing.url }, '这份文件不是财报，没有收');
      continue;
    }
    const outcome = await saveEarningsReport(deps.db, {
      company: listing.company,
      companyName: listing.name,
      facts,
      document: {
        market: filing.market,
        title: filing.title,
        url: filing.url,
        disclosedAt: filing.disclosedAt.toISOString(),
      },
      disclosedOn,
    });
    totals[outcome] += 1;
  }
  return totals;
}

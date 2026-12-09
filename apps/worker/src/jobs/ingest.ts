import {
  claimDueSources,
  claimItemsForStage,
  listKnownGames,
  listWechatSources,
} from '@sheepfold/db';
import { ACTIVE_ITEM_STAGES, type ActiveItemStage } from '@sheepfold/domain';
import {
  enqueueFetch,
  enqueueItemStage,
  FetchSourceJob,
  ItemJob,
  LinkAccountsJob,
  QUEUES,
  SCHEDULES,
  STAGE_QUEUES,
  WECHAT_REFRESH_MINUTES,
} from '@sheepfold/queue';
import { extractArticle, fetchSource } from '@sheepfold/sources';
import { refreshWechatFeeds } from '@sheepfold/sources/we-mp-rss';
import { followPendingXAccounts, subscribePendingWechat } from '../accounts';
import { runFetchJob } from '../fetch-job';
import { runEmbed, runEnrich, runExtract, type PipelineDeps } from '../pipeline';
import { cached, type WorkerContext } from './context';

export const CONCURRENCY = { fetch: 16, extract: 8, enrich: 4, embed: 4 };
const DISPATCH_LIMIT: Record<ActiveItemStage, number> = { extract: 120, enrich: 60, embed: 120 };

export async function registerIngest(ctx: WorkerContext): Promise<readonly ActiveItemStage[]> {
  const { db, boss, logger, llm, fetchCtx } = ctx;

  await boss.work(QUEUES.scheduleTick, async () => {
    const due = await claimDueSources(db, new Date());
    for (const source of due) {
      await enqueueFetch(boss, { sourceId: source.id, trigger: 'schedule' });
    }
    if (due.length > 0) logger.info({ count: due.length }, '已为到期信源排队');
  });
  await ctx.schedule(SCHEDULES.scheduleTick);

  await boss.work(QUEUES.fetchSource, { localConcurrency: CONCURRENCY.fetch }, async ([job]) => {
    if (!job) return;
    await runFetchJob(
      { db, logger, fetcher: (config) => fetchSource(config, fetchCtx) },
      FetchSourceJob.parse(job.data),
    );
  });

  const stages: readonly ActiveItemStage[] = llm ? ACTIVE_ITEM_STAGES : ['extract'];
  await boss.work(QUEUES.dispatchItems, async () => {
    const now = new Date();
    for (const stage of stages) {
      const ids = await claimItemsForStage(db, stage, DISPATCH_LIMIT[stage], now);
      for (const id of ids) await enqueueItemStage(boss, stage, id);
      if (ids.length > 0) logger.debug({ stage, count: ids.length }, '已派发条目');
    }
  });
  await ctx.schedule(SCHEDULES.dispatchItems);

  const pipeline: PipelineDeps = {
    db,
    logger,
    llm: llm ?? {
      analyzeItem: () => Promise.reject(new Error('LLM 未配置')),
      translateMarkdown: () => Promise.reject(new Error('LLM 未配置')),
      embed: () => Promise.reject(new Error('LLM 未配置')),
    },
    extract: (url) => extractArticle(url, fetchCtx),
    knownGames: cached(10 * 60_000, () => listKnownGames(db)),
  };
  const handlers = { extract: runExtract, enrich: runEnrich, embed: runEmbed };
  for (const stage of stages) {
    await boss.work(
      STAGE_QUEUES[stage],
      { localConcurrency: CONCURRENCY[stage] },
      async ([job]) => {
        if (!job) return;
        await handlers[stage](pipeline, ItemJob.parse(job.data).itemId);
      },
    );
  }

  await registerWechat(ctx);
  return stages;
}

async function registerWechat(ctx: WorkerContext): Promise<void> {
  const { db, boss, logger } = ctx;
  const baseUrl = ctx.fetchCtx.wechatRssBaseUrl;
  const password = process.env.WEMP_ADMIN_PASSWORD || undefined;
  const pausedUntil = process.env.WECHAT_REFRESH_PAUSED_UNTIL
    ? new Date(process.env.WECHAT_REFRESH_PAUSED_UNTIL)
    : null;

  if (baseUrl && password) {
    await boss.work(QUEUES.wechatRefresh, async () => {
      const now = new Date();
      if (pausedUntil && now < pausedUntil) {
        logger.info({ until: pausedUntil }, '公众号更新暂停中');
        return;
      }
      const sources = await listWechatSources(db);
      if (sources.length === 0) return;
      const slot = Math.floor(now.getTime() / (WECHAT_REFRESH_MINUTES * 60_000));
      const source = sources[slot % sources.length]!;
      const [result] = await refreshWechatFeeds({
        baseUrl,
        password,
        feedIds: [source.feedId],
        intervalMs: 0,
      });
      // we-mp-rss 在后台线程里取文章，稍等再抓 RSS
      await enqueueFetch(
        boss,
        { sourceId: source.sourceId, trigger: 'schedule' },
        { startAfterSeconds: 60 },
      );
      logger.info({ sourceId: source.sourceId, result }, '已让 we-mp-rss 更新公众号');
    });
    await ctx.schedule(SCHEDULES.wechatRefresh);
  } else {
    logger.warn('未配置 WECHAT_RSS_BASE_URL 或 WEMP_ADMIN_PASSWORD，不会触发公众号更新');
  }

  const accountDeps = {
    db,
    logger,
    twitterAuthToken: process.env.TWITTER_AUTH_TOKEN || undefined,
    wechat: baseUrl && password ? { baseUrl, password, pausedUntil } : undefined,
  };
  await boss.work(QUEUES.linkAccounts, async ([job]) => {
    if (!job) return;
    const { platform } = LinkAccountsJob.parse(job.data);
    if (platform === 'x') await followPendingXAccounts(accountDeps);
    else await subscribePendingWechat(accountDeps);
  });
  await ctx.schedule(SCHEDULES.linkX);
  await ctx.schedule(SCHEDULES.linkWechat);
}

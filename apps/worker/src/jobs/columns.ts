import { hasOssProjects, hasSteamApps } from '@sheepfold/db';
import {
  ColumnJob,
  GamesJob,
  MiniGamesJob,
  QUEUES,
  SCHEDULES,
  type Schedule,
} from '@sheepfold/queue';
import { refreshColumn } from '../columns';
import { refreshGames, sampleBilibili, sampleFollowers, samplePlayers } from '../games';
import { refreshMiniGames } from '../mini-games';
import { refreshOssProjects } from '../oss';
import { refreshSteamCatalog } from '../steam-catalog';
import { columnActive, type WorkerContext } from './context';

async function sendNow(ctx: WorkerContext, schedule: Schedule): Promise<void> {
  await ctx.boss.send(
    schedule.queue,
    schedule.data,
    schedule.singletonKey ? { singletonKey: schedule.singletonKey } : {},
  );
}

const COLUMN_SCHEDULES = [
  SCHEDULES.rankings,
  SCHEDULES.competitions,
  SCHEDULES.giveaways,
  SCHEDULES.licenses,
  SCHEDULES.earnings,
  SCHEDULES.mobileRevenue,
];
const INDIE_SCHEDULES = [
  SCHEDULES.gamesRefresh,
  SCHEDULES.gamesPlayers,
  SCHEDULES.gamesFollowers,
  SCHEDULES.gamesBilibili,
];

export async function registerColumns(ctx: WorkerContext): Promise<void> {
  const { db, boss, logger, llm, fetchCtx, taptap } = ctx;

  await boss.work(QUEUES.refreshColumn, async ([job]) => {
    if (!job) return;
    const { column, sinceDays } = ColumnJob.parse(job.data);
    if (!(await columnActive(db, column))) return;
    await refreshColumn(
      {
        db,
        logger,
        ...(llm ? { llm } : {}),
        ctx: fetchCtx,
        aaApiKey: process.env.ARTIFICIAL_ANALYSIS_API_KEY || undefined,
      },
      column,
      sinceDays,
    );
  });
  for (const schedule of COLUMN_SCHEDULES) {
    await ctx.schedule(schedule);
    await sendNow(ctx, schedule);
  }

  await boss.work(QUEUES.games, { localConcurrency: 3 }, async ([job]) => {
    if (!job) return;
    const { task } = GamesJob.parse(job.data);
    if (!(await columnActive(db, 'indie'))) return;
    const deps = {
      db,
      logger,
      ctx: fetchCtx,
      llm: llm ?? undefined,
      taptap,
      rawgApiKey: process.env.RAWG_API_KEY || undefined,
    };
    if (task === 'refresh') await refreshGames(deps);
    else if (task === 'bilibili') await sampleBilibili(deps);
    else if (task === 'followers') await sampleFollowers(deps);
    else await samplePlayers(deps);
  });
  for (const schedule of INDIE_SCHEDULES) await ctx.schedule(schedule);
  await sendNow(ctx, SCHEDULES.gamesRefresh);

  const githubToken = process.env.GITHUB_TOKEN || undefined;
  await boss.work(QUEUES.oss, async ([job]) => {
    if (!job) return;
    if (!githubToken) {
      logger.warn('没有配置 GITHUB_TOKEN，开源项目专栏不更新');
      return;
    }
    if (!(await columnActive(db, 'oss'))) return;
    await refreshOssProjects({
      db,
      logger,
      ctx: fetchCtx,
      token: githubToken,
      llm: llm ?? undefined,
    });
  });
  await ctx.schedule(SCHEDULES.oss);
  if (!(await hasOssProjects(db))) await sendNow(ctx, SCHEDULES.oss);

  await boss.work(QUEUES.steamCatalog, async ([job]) => {
    if (!job) return;
    await refreshSteamCatalog({ db, logger, ctx: fetchCtx });
  });
  await ctx.schedule(SCHEDULES.steamCatalog);
  if (!(await hasSteamApps(db))) await sendNow(ctx, SCHEDULES.steamCatalog);

  await boss.work(QUEUES.miniGames, async ([job]) => {
    if (!job) return;
    const { task } = MiniGamesJob.parse(job.data);
    if (!(await columnActive(db, 'mini_games'))) return;
    await refreshMiniGames({ db, logger, ctx: fetchCtx, taptap }, task);
  });
  for (const schedule of taptap
    ? [SCHEDULES.miniTaptap, SCHEDULES.miniGravity]
    : [SCHEDULES.miniGravity]) {
    await ctx.schedule(schedule);
    await sendNow(ctx, schedule);
  }
}

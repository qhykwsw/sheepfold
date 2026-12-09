import { getDailyBriefEdition, listOfficialXHandles, refreshBuzz } from '@sheepfold/db';
import { dayRange, shanghaiDay, shiftDay } from '@sheepfold/domain';
import { DailyBriefJob, enqueueDemoSync, QUEUES, SCHEDULES } from '@sheepfold/queue';
import { generateDailyBrief, runClusterBatch, type EventDeps } from '../events';
import { runTopicPipeline } from '../topics';
import { cached, type WorkerContext } from './context';

export async function registerEvents(
  ctx: WorkerContext,
  options: { demoSync: boolean },
): Promise<void> {
  const { db, boss, logger, llm } = ctx;

  await boss.work(QUEUES.refreshBuzz, async () => {
    await refreshBuzz(db, new Date());
  });
  await ctx.schedule(SCHEDULES.refreshBuzz);

  if (!llm) return;
  const eventDeps: EventDeps = {
    db,
    logger,
    llm,
    officialXHandles: cached(10 * 60_000, () => listOfficialXHandles(db)),
  };

  await boss.work(QUEUES.clusterItems, async () => {
    const counts = await runClusterBatch(eventDeps);
    if (counts.attached + counts.created + counts.ignored > 0) logger.info(counts, '已聚合条目');
  });
  await ctx.schedule(SCHEDULES.clusterItems);

  await boss.work(QUEUES.topics, async () => {
    const counts = await runTopicPipeline({ db, logger, llm });
    if (counts.embedded + counts.backfilled + counts.assigned > 0) {
      logger.info(counts, '话题已更新');
    }
  });
  await ctx.schedule(SCHEDULES.topics);

  await boss.work(QUEUES.dailyBrief, async ([job]) => {
    const data = DailyBriefJob.parse(job?.data ?? {});
    const now = new Date();
    // 白天的版覆盖到出版的整点；排队晚了几分钟也算那个整点出的
    const until = data.partial
      ? new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000)
      : undefined;
    const day = data.day ?? (data.partial ? shanghaiDay(now) : shiftDay(shanghaiDay(now), -1));
    try {
      const outcome = await generateDailyBrief(eventDeps, day, until ? { until } : {});
      logger.info({ day, partial: Boolean(until), outcome }, '每日简报');
      if (outcome === 'generated' && options.demoSync) await enqueueDemoSync(boss, 'schedule');
    } catch (error) {
      logger.warn({ day, err: error }, '每日简报暂未生成');
      throw error;
    }
  });
  await ctx.schedule(SCHEDULES.briefFinal);
  await ctx.schedule(SCHEDULES.briefPartial);

  // 还没到点就留给定时任务，免得凌晨重启时提前生成、漏掉前一天深夜才发现的事件
  const now = new Date();
  const today = shanghaiDay(now);
  const yesterday = shiftDay(today, -1);
  const [minute, hour] = SCHEDULES.briefFinal.cron.split(' ').map(Number);
  const dueAt = new Date(dayRange(today).from.getTime() + (hour! * 60 + minute!) * 60_000);
  if (now >= dueAt && !(await getDailyBriefEdition(db, yesterday))?.final) {
    await boss.send(QUEUES.dailyBrief, { day: yesterday }, { singletonKey: yesterday });
  }
}

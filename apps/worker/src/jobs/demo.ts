import { interruptRunningDemoSyncRuns } from '@sheepfold/db';
import { DemoSyncJob, QUEUES, SCHEDULES } from '@sheepfold/queue';
import { runDemoSync, type DemoConfig } from '../demo';
import type { WorkerContext } from './context';

export async function registerDemoSync(ctx: WorkerContext, config: DemoConfig): Promise<void> {
  const { db, pool, boss, logger } = ctx;
  const deps = { db, pool, logger, ...config };
  await interruptRunningDemoSyncRuns(db, new Date());
  await boss.work(QUEUES.demoSync, async ([job]) => {
    await runDemoSync(deps, DemoSyncJob.parse(job?.data ?? {}).trigger);
  });
  await ctx.schedule(SCHEDULES.demoSync);
  logger.info(
    { retentionDays: config.retentionDays, fullText: config.fullText },
    '已开启演示库同步',
  );
}

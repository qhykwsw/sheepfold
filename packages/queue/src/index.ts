import {
  AGENT_TIMEOUT_MINUTES,
  AgentTask,
  COLUMNS,
  PC_PART_BROWSE_MINUTES,
  RunTrigger,
  type ActiveItemStage,
} from '@sheepfold/domain';
import { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { agentTaskKey, QUEUES, STAGE_QUEUES, type QueueName } from './names';
import type { Schedule } from './schedules';

export { PgBoss } from 'pg-boss';
export { agentTaskKey, QUEUES, STAGE_QUEUES, type QueueName } from './names';
export {
  cadenceOf,
  clockOf,
  SCHEDULES,
  scheduleTask,
  WECHAT_REFRESH_MINUTES,
  type Schedule,
} from './schedules';

export const ItemJob = z.object({ itemId: z.number().int().positive() });
export type ItemJob = z.infer<typeof ItemJob>;

export const FetchSourceJob = z.object({
  sourceId: z.number().int().positive(),
  trigger: RunTrigger,
});
export type FetchSourceJob = z.infer<typeof FetchSourceJob>;

export const ColumnJob = z.object({
  column: z.enum(COLUMNS).exclude(['indie', 'major_games', 'oss', 'mini_games', 'pc_parts']),
  sinceDays: z.number().int().positive().max(800).optional(),
});
export type ColumnJob = z.infer<typeof ColumnJob>;

export const GamesJob = z.object({
  task: z.enum(['refresh', 'players', 'followers', 'bilibili']),
});
export type GamesJob = z.infer<typeof GamesJob>;

export const MiniGamesJob = z.object({ task: z.enum(['taptap', 'gravity']) });
export type MiniGamesJob = z.infer<typeof MiniGamesJob>;

export const LinkAccountsJob = z.object({ platform: z.enum(['x', 'wechat']) });
export type LinkAccountsJob = z.infer<typeof LinkAccountsJob>;

export const DailyBriefJob = z.object({
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  partial: z.boolean().optional(),
});
export type DailyBriefJob = z.infer<typeof DailyBriefJob>;

export const DemoSyncJob = z.object({
  trigger: z.enum(['schedule', 'manual']).default('schedule'),
});
export type DemoSyncJob = z.infer<typeof DemoSyncJob>;

export async function startQueue(
  connectionString: string,
  role: 'worker' | 'agent' | 'client',
  onError: (error: Error) => void,
): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    schema: 'pgboss',
    application_name: `sheepfold-${role}`,
    max: role === 'client' ? 2 : 10,
    ...(role === 'client' ? { supervise: false, schedule: false } : {}),
  });
  boss.on('error', onError);
  await boss.start();
  if (role !== 'client') await ensureQueues(boss);
  return boss;
}

type QueueOptions = NonNullable<Parameters<PgBoss['createQueue']>[1]>;

export const AGENT_TASK_EXPIRE_SECONDS =
  (Math.max(...Object.values(AGENT_TIMEOUT_MINUTES)) + 5) * 60;

const QUEUE_OPTIONS = {
  [QUEUES.scheduleTick]: { policy: 'stately', retryLimit: 0, expireInSeconds: 60 },
  [QUEUES.fetchSource]: { policy: 'stately', retryLimit: 0, expireInSeconds: 900 },
  [QUEUES.dispatchItems]: { policy: 'stately', retryLimit: 0, expireInSeconds: 60 },
  [QUEUES.itemExtract]: { policy: 'stately', retryLimit: 0, expireInSeconds: 300 },
  [QUEUES.itemEnrich]: { policy: 'stately', retryLimit: 0, expireInSeconds: 900 },
  [QUEUES.itemEmbed]: { policy: 'stately', retryLimit: 0, expireInSeconds: 120 },
  [QUEUES.clusterItems]: { policy: 'stately', retryLimit: 0, expireInSeconds: 900 },
  [QUEUES.refreshBuzz]: { policy: 'stately', retryLimit: 0, expireInSeconds: 300 },
  // 前一天的条目还没处理完时任务会失败，靠重试等它们处理完
  [QUEUES.dailyBrief]: { policy: 'stately', retryLimit: 24, retryDelay: 600, expireInSeconds: 600 },
  [QUEUES.topics]: { policy: 'stately', retryLimit: 0, expireInSeconds: 1800 },
  [QUEUES.wechatRefresh]: { policy: 'stately', retryLimit: 0, expireInSeconds: 300 },
  [QUEUES.linkAccounts]: { policy: 'stately', retryLimit: 0, expireInSeconds: 3600 },
  [QUEUES.refreshColumn]: {
    policy: 'stately',
    retryLimit: 2,
    retryDelay: 600,
    expireInSeconds: 900,
  },
  [QUEUES.games]: { policy: 'stately', retryLimit: 0, expireInSeconds: 5400 },
  [QUEUES.oss]: { policy: 'stately', retryLimit: 0, expireInSeconds: 3 * 3600 },
  [QUEUES.steamCatalog]: { policy: 'stately', retryLimit: 0, expireInSeconds: 5 * 3600 },
  [QUEUES.miniGames]: { policy: 'stately', retryLimit: 0, expireInSeconds: 1800 },
  [QUEUES.pcPartBrowse]: {
    policy: 'stately',
    retryLimit: 0,
    expireInSeconds: (PC_PART_BROWSE_MINUTES + 15) * 60,
  },
  [QUEUES.agentTask]: {
    policy: 'stately',
    retryLimit: 0,
    expireInSeconds: AGENT_TASK_EXPIRE_SECONDS,
  },
  [QUEUES.agentSweep]: { policy: 'stately', retryLimit: 0, expireInSeconds: 120 },
  [QUEUES.trendSweep]: { policy: 'stately', retryLimit: 0, expireInSeconds: 120 },
  [QUEUES.pcPartSweep]: { policy: 'stately', retryLimit: 0, expireInSeconds: 120 },
  [QUEUES.demoSync]: { policy: 'stately', retryLimit: 0, expireInSeconds: 1800 },
} satisfies Record<QueueName, QueueOptions>;

// 队列建好后 policy 改不了，只更新其余参数
async function ensureQueues(boss: PgBoss): Promise<void> {
  for (const [name, options] of Object.entries(QUEUE_OPTIONS)) {
    const queue = await boss.getQueue(name);
    if (!queue) {
      await boss.createQueue(name, options);
      continue;
    }
    const { policy: _policy, ...updatable } = options;
    const stale = Object.entries(updatable).some(
      ([key, value]) => queue[key as keyof typeof queue] !== value,
    );
    if (stale) await boss.updateQueue(name, updatable);
  }
}

export async function enqueueFetch(
  boss: PgBoss,
  job: FetchSourceJob,
  options: { startAfterSeconds?: number } = {},
): Promise<string | null> {
  return boss.send(QUEUES.fetchSource, FetchSourceJob.parse(job), {
    singletonKey: String(job.sourceId),
    ...(options.startAfterSeconds ? { startAfter: options.startAfterSeconds } : {}),
  });
}

export async function enqueueItemStage(
  boss: PgBoss,
  stage: ActiveItemStage,
  itemId: number,
): Promise<string | null> {
  return boss.send(STAGE_QUEUES[stage], ItemJob.parse({ itemId }), {
    singletonKey: String(itemId),
  });
}

export async function enqueueAgentTask(boss: PgBoss, task: AgentTask): Promise<string | null> {
  const parsed = AgentTask.parse(task);
  return boss.send(QUEUES.agentTask, parsed, { singletonKey: agentTaskKey(parsed) });
}

export async function enqueueDemoSync(
  boss: PgBoss,
  trigger: DemoSyncJob['trigger'] = 'manual',
): Promise<string | null> {
  return boss.send(QUEUES.demoSync, DemoSyncJob.parse({ trigger }));
}

export async function enqueueEarningsBackfill(
  boss: PgBoss,
  sinceDays: number,
): Promise<string | null> {
  return boss.send(QUEUES.refreshColumn, ColumnJob.parse({ column: 'earnings', sinceDays }), {
    singletonKey: 'earnings-backfill',
    expireInSeconds: 4 * 3600,
    retryLimit: 0,
  });
}

export async function isDemoSyncScheduled(boss: PgBoss): Promise<boolean> {
  return (await boss.getSchedules(QUEUES.demoSync)).length > 0;
}

export async function applySchedule(boss: PgBoss, schedule: Schedule): Promise<void> {
  await boss.schedule(schedule.queue, schedule.cron, schedule.data, {
    ...(schedule.shanghai ? { tz: 'Asia/Shanghai' } : {}),
    ...(schedule.key ? { key: schedule.key } : {}),
    ...(schedule.singletonKey ? { singletonKey: schedule.singletonKey } : {}),
  });
}

export async function pruneSchedules(
  boss: PgBoss,
  queues: readonly QueueName[],
  keep: readonly Schedule[],
): Promise<string[]> {
  const kept = new Set(keep.map((schedule) => `${schedule.queue}\u0000${schedule.key}`));
  const removed: string[] = [];
  for (const queue of new Set(queues)) {
    for (const schedule of await boss.getSchedules(queue)) {
      const key = schedule.key ?? '';
      if (kept.has(`${queue}\u0000${key}`)) continue;
      await boss.unschedule(queue, key);
      removed.push(`${queue} ${key}`.trim());
    }
  }
  return removed;
}

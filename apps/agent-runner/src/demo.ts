import { latestDemoSyncRunId, nextDemoSyncRun, type Database } from '@sheepfold/db';
import { enqueueDemoSync, isDemoSyncScheduled, type PgBoss } from '@sheepfold/queue';
import { setTimeout as sleep } from 'node:timers/promises';
import { CommandError } from './commands';

export interface DemoSyncCommandDeps {
  db: Database;
  boss: PgBoss;
  progress?: (line: string) => void;
  pollMs?: number;
  timeoutMs?: number;
}

export async function demoSync(
  deps: DemoSyncCommandDeps,
): Promise<{ output: string; ok: boolean }> {
  if (!(await isDemoSyncScheduled(deps.boss))) {
    throw new CommandError(
      'worker 没有开演示库同步：在 .env 里配好 DEMO_DATABASE_URL，执行 pnpm app:up 后再试',
    );
  }
  const lastRunId = await latestDemoSyncRunId(deps.db);
  const queued = await enqueueDemoSync(deps.boss);
  deps.progress?.(queued ? '已排队，等 worker 同步……' : '已经有一次同步在排队，等它跑完……');
  const timeoutMs = deps.timeoutMs ?? 40 * 60_000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = await nextDemoSyncRun(deps.db, lastRunId);
    if (run?.status === 'failed') {
      return { ok: false, output: `演示库同步失败：${run.errorMessage ?? '原因未知'}` };
    }
    if (run?.status === 'succeeded') {
      const seconds = ((run.durationMs ?? 0) / 1000).toFixed(1);
      const tables = Object.entries(run.tables ?? {}).map(
        ([table, rows]) => `  ${table} 写入 ${rows.written} 行，删除 ${rows.deleted} 行`,
      );
      return {
        ok: true,
        output: [
          run.rowsWritten || run.rowsDeleted
            ? `演示库已同步，用时 ${seconds} 秒：写入 ${run.rowsWritten ?? 0} 行，删除 ${run.rowsDeleted ?? 0} 行`
            : `演示库已同步，用时 ${seconds} 秒：两边一致，没有要写的行`,
          ...tables,
        ].join('\n'),
      };
    }
    if (Date.now() > deadline) {
      return {
        ok: false,
        output: `等了 ${Math.round(timeoutMs / 60_000)} 分钟还没有结果，看 worker 的日志：docker compose logs worker`,
      };
    }
    await sleep(deps.pollMs ?? 2000);
  }
}

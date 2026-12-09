import { getLatestActivity, type Database } from '@sheepfold/db';

const SNAPSHOT_AFTER_MS = 20 * 60_000;

export interface Clock {
  now: Date;
  fetchAt: Date | null;
  itemAt: Date | null;
  snapshot: boolean;
}

// 开发机的库是不会自己更新的快照，开发模式下拿快照那一刻当现在，免得"多久没更新"这类判断被快照的年龄带偏
export async function resolveClock(db: Database): Promise<Clock> {
  const { fetchAt, itemAt } = await getLatestActivity(db);
  const real = new Date();
  const latest = [fetchAt, itemAt]
    .filter((value): value is Date => value !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const snapshot =
    process.env.NODE_ENV !== 'production' &&
    latest !== undefined &&
    real.getTime() - latest.getTime() > SNAPSHOT_AFTER_MS;
  return { now: snapshot ? latest : real, fetchAt, itemAt, snapshot };
}

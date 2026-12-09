import { createDb, requireEnv, type Database, type DbHandle } from '@sheepfold/db';
import { startQueue, type PgBoss } from '@sheepfold/queue';

// 开发模式热更新会重复执行模块，把连接挂在 globalThis 上复用
const cache = globalThis as typeof globalThis & {
  sheepfoldDb?: DbHandle;
  sheepfoldQueue?: Promise<PgBoss>;
};

export function getDb(): Database {
  cache.sheepfoldDb ??= createDb(requireEnv('DATABASE_URL'), { max: 5 });
  return cache.sheepfoldDb.db;
}

export function getQueue(): Promise<PgBoss> {
  cache.sheepfoldQueue ??= startQueue(requireEnv('DATABASE_URL'), 'client', (error) =>
    console.error('[queue]', error),
  );
  return cache.sheepfoldQueue;
}

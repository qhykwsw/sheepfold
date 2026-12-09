import { createDb, requireEnv, type Database, type DbHandle } from '@sheepfold/db';

// 开发模式热更新会重复执行模块，把连接挂在 globalThis 上复用
const cache = globalThis as typeof globalThis & { sheepfoldWebDb?: DbHandle };

export function getDb(): Database {
  cache.sheepfoldWebDb ??= createDb(requireEnv('DATABASE_URL'), {
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
  });
  return cache.sheepfoldWebDb.db;
}

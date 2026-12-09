import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

export interface DbHandle {
  db: Database;
  pool: Pool;
  close: () => Promise<void>;
}

export type DbPool = Pool;
export type DbClient = PoolClient;

export interface DbOptions {
  max?: number;
  connectionTimeoutMillis?: number;
  queryTimeoutMillis?: number;
}

export function createDb(connectionString: string, options: DbOptions = {}): DbHandle {
  const pool = new Pool({
    connectionString,
    max: options.max ?? 10,
    ...(options.connectionTimeoutMillis
      ? { connectionTimeoutMillis: options.connectionTimeoutMillis }
      : {}),
    ...(options.queryTimeoutMillis
      ? { query_timeout: options.queryTimeoutMillis, keepAlive: true }
      : {}),
  });
  const db = drizzle(pool, { schema, casing: 'snake_case' });
  return { db, pool, close: () => pool.end() };
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

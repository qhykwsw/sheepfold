import { listDomains, type Database, type DbPool } from '@sheepfold/db';
import { columnDomains, type Column } from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import { applySchedule, type PgBoss, type Schedule } from '@sheepfold/queue';
import type { FetchContext } from '@sheepfold/sources';
import type { Logger } from 'pino';
import type { TaptapSource } from '../private';

export interface WorkerContext {
  db: Database;
  pool: DbPool;
  boss: PgBoss;
  logger: Logger;
  llm: Llm | null;
  fetchCtx: FetchContext;
  taptap: TaptapSource | null;
  schedule: (schedule: Schedule) => Promise<void>;
}

export function scheduleRecorder(boss: PgBoss) {
  const applied: Schedule[] = [];
  return {
    applied,
    schedule: async (schedule: Schedule) => {
      await applySchedule(boss, schedule);
      applied.push(schedule);
    },
  };
}

export async function columnActive(db: Database, column: Column): Promise<boolean> {
  const active = new Set((await listDomains(db)).map((domain) => domain.slug));
  return columnDomains(column).some((slug) => active.has(slug));
}

export function cached<T>(ttlMs: number, load: () => Promise<T>): () => Promise<T> {
  let entry: { at: number; value: Promise<T> } | undefined;
  return () => {
    if (!entry || Date.now() - entry.at > ttlMs) {
      const value = load();
      entry = { at: Date.now(), value };
      value.catch(() => (entry = undefined));
    }
    return entry.value;
  };
}

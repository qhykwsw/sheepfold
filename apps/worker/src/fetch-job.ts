import {
  completeFetchRun,
  failFetchRun,
  getSourceWithConfig,
  startFetchRun,
  type Database,
} from '@sheepfold/db';
import type { FetchedItem, RunTrigger, SourceConfig } from '@sheepfold/domain';
import { SourceFetchError } from '@sheepfold/sources';
import type { Logger } from 'pino';

export type Fetcher = (config: SourceConfig) => Promise<FetchedItem[]>;

export interface FetchJobDeps {
  db: Database;
  fetcher: Fetcher;
  logger: Logger;
  now?: () => Date;
}

export type FetchOutcome =
  | { status: 'skipped'; reason: string }
  | { status: 'succeeded'; runId: number; itemsFetched: number; itemsNew: number }
  | { status: 'failed'; runId: number; errorKind: SourceFetchError['kind'] };

export async function runFetchJob(
  deps: FetchJobDeps,
  input: { sourceId: number; trigger: RunTrigger },
): Promise<FetchOutcome> {
  const now = deps.now ?? (() => new Date());
  const row = await getSourceWithConfig(deps.db, input.sourceId);
  if (!row) return { status: 'skipped', reason: '信源不存在' };
  if (!row.source.enabled && input.trigger === 'schedule') {
    return { status: 'skipped', reason: '信源已停用' };
  }

  const log = deps.logger.child({ source: row.source.slug, trigger: input.trigger });
  const runId = await startFetchRun(deps.db, {
    sourceId: row.source.id,
    configId: row.config?.id ?? null,
    trigger: input.trigger,
    startedAt: now(),
  });

  try {
    if (!row.config) throw new SourceFetchError('unsupported', '信源没有配置');
    const fetched = await deps.fetcher(row.config.spec);
    const { itemsNew } = await completeFetchRun(deps.db, {
      runId,
      sourceId: row.source.id,
      fetched,
      finishedAt: now(),
    });
    log.info({ runId, itemsFetched: fetched.length, itemsNew }, '抓取成功');
    return { status: 'succeeded', runId, itemsFetched: fetched.length, itemsNew };
  } catch (error) {
    const errorKind = error instanceof SourceFetchError ? error.kind : 'parse';
    const errorMessage = error instanceof Error ? error.message : String(error);
    await failFetchRun(deps.db, {
      runId,
      sourceId: row.source.id,
      errorKind,
      errorMessage,
      finishedAt: now(),
    });
    log.warn({ runId, errorKind, err: error }, '抓取失败');
    return { status: 'failed', runId, errorKind };
  }
}

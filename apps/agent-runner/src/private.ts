import { existsSync } from 'node:fs';
import type { Database } from '@sheepfold/db';
import type { Logger } from 'pino';
import type { Executor } from './codex';

// 私有部分要用的公开代码只从这个文件取，所以把它用到的包整个转出去，它不进包清单和锁文件
export * as database from '@sheepfold/db';
export * as domain from '@sheepfold/domain';
export type { Logger } from 'pino';
export type { Executor } from './codex';
export { AGENT_MODELS } from './models';
export { decideBrowse } from './pc-parts';

export interface BrowseDeps {
  db: Database;
  logger: Logger;
  executor: Executor;
  repoRoot: string;
  now?: () => Date;
}

export interface BrowseOptions {
  manual: boolean;
  limit?: number;
  request?: number;
}

export type RunPcPartBrowse = (
  deps: BrowseDeps,
  runId: number,
  log: string[],
  options: BrowseOptions,
) => Promise<{ outcome: string; summary: string }>;

export interface PrivateRunner {
  runPcPartBrowse: RunPcPartBrowse;
}

const ENTRY = new URL('../../../private/agent-runner.ts', import.meta.url);

export async function loadPrivateRunner(): Promise<PrivateRunner | null> {
  if (!existsSync(ENTRY)) return null;
  return (await import(ENTRY.href)) as PrivateRunner;
}

import { recordAgentAction, type Database } from '@sheepfold/db';
import { type FetchedItem, SourceConfig } from '@sheepfold/domain';

export interface CommandDeps {
  db: Database;
  fetcher: (config: SourceConfig) => Promise<FetchedItem[]>;
  runId: number | null;
  now: () => Date;
}

export class CommandError extends Error {}

export const time = (date: Date | null | undefined) =>
  date ? date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—';

export async function record(
  deps: CommandDeps,
  action: string,
  subject: string,
  detail: Record<string, unknown>,
  note: string | null,
) {
  await recordAgentAction(deps.db, { runId: deps.runId, action, subject, detail, note });
}

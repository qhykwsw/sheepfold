import { loadMajorStudios, type Database } from '@sheepfold/db';
import { createMajorStudioMatcher, type MajorStudioMatcher } from '@sheepfold/domain';
import type { Llm } from '@sheepfold/llm';
import type { FetchContext } from '@sheepfold/sources';
import type { Logger } from 'pino';

export interface GameDeps {
  db: Database;
  logger: Logger;
  ctx: FetchContext;
  llm?: Pick<Llm, 'judgeGame' | 'writeGameBlurb' | 'pickMainGames' | 'matchGameEntry'> | undefined;
  studios?: MajorStudioMatcher | undefined;
  now?: () => Date;
}

let cached: Promise<MajorStudioMatcher> | undefined;

export function majorStudios(deps: Pick<GameDeps, 'studios'>): Promise<MajorStudioMatcher> {
  if (deps.studios) return Promise.resolve(deps.studios);
  cached ??= loadMajorStudios().then(createMajorStudioMatcher);
  cached.catch(() => (cached = undefined));
  return cached;
}

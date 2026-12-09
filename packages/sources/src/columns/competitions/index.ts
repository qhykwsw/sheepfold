import type { Competition, CompetitionPlatform } from '@sheepfold/domain';
import type { FetchContext } from '../../http';
import { fetchDatafountainCompetitions } from './datafountain';
import { fetchDevpostCompetitions } from './devpost';
import { fetchEvalaiCompetitions } from './evalai';
import { fetchKaggleCompetitions } from './kaggle';
import { fetchTianchiCompetitions } from './tianchi';
import { fetchXfyunCompetitions } from './xfyun';
import { fetchZindiCompetitions } from './zindi';

export { parseDatafountainCompetitions } from './datafountain';
export { parseDevpostCompetitions } from './devpost';
export { parseEvalaiCompetitions } from './evalai';
export { parseKaggleCompetitions } from './kaggle';
export { parseTianchiCompetitions } from './tianchi';
export { parseXfyunCompetitions } from './xfyun';
export { parseZindiCompetitions } from './zindi';

const FETCHERS: Record<
  CompetitionPlatform,
  (ctx: FetchContext, now: Date) => Promise<Competition[]>
> = {
  kaggle: fetchKaggleCompetitions,
  tianchi: fetchTianchiCompetitions,
  xfyun: fetchXfyunCompetitions,
  devpost: fetchDevpostCompetitions,
  zindi: fetchZindiCompetitions,
  evalai: fetchEvalaiCompetitions,
  datafountain: fetchDatafountainCompetitions,
};

export function fetchCompetitions(
  platform: CompetitionPlatform,
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  return FETCHERS[platform](ctx, now);
}

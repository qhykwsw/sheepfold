import type { Arena, ArenaEntry } from '@sheepfold/domain';
import { parquetReadObjects } from 'hyparquet';
import { SourceFetchError } from '../errors';
import { httpGetBytes, type FetchContext } from '../http';

const parquetUrl = (arena: Arena) =>
  `https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/main/${arena}/latest-00000-of-00001.parquet`;

// parquet 里的整数列会读成 bigint
const optionalNumber = (value: unknown) =>
  typeof value === 'number' || typeof value === 'bigint' ? Number(value) : null;
const optionalString = (value: unknown) => (typeof value === 'string' && value ? value : null);

export async function parseArenaParquet(arena: Arena, file: ArrayBuffer): Promise<ArenaEntry[]> {
  const rows = await parquetReadObjects({ file });
  const entries = rows
    .filter((row) => row.category === 'overall')
    .map((row) => ({
      source: 'lmarena' as const,
      arena,
      publishDate: String(row.leaderboard_publish_date),
      rank: Number(row.rank),
      modelName: String(row.model_name),
      organization: optionalString(row.organization),
      license: optionalString(row.license),
      rating: Number(row.rating),
      ratingLower: optionalNumber(row.rating_lower),
      ratingUpper: optionalNumber(row.rating_upper),
      votes: optionalNumber(row.vote_count),
    }));
  if (entries.length === 0) throw new SourceFetchError('empty', `${arena} 榜单没有总榜数据`);
  if (entries.some((e) => !e.modelName || Number.isNaN(e.rank) || Number.isNaN(e.rating))) {
    throw new SourceFetchError('invalid', `${arena} 榜单的字段变了`);
  }
  return entries;
}

export async function fetchArenaLeaderboard(
  arena: Arena,
  ctx: FetchContext,
): Promise<ArenaEntry[]> {
  return parseArenaParquet(arena, await httpGetBytes(parquetUrl(arena), ctx));
}

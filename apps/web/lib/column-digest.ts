import {
  getArenaLeaderboard,
  getLlmBenchmarks,
  listEarningsReports,
  listLicenseBatches,
} from '@sheepfold/db';
import { EARNINGS_WINDOW_DAYS, shanghaiDay, shiftDay } from '@sheepfold/domain';
import { earningsDomainSlugs } from './earnings';
import { topDistinctModels } from './models';
import { getDb } from './server';

export interface RankingRow {
  key: string;
  name: string;
  maker: string | null;
  score: number;
  text: string;
  rank: number | null;
  previousRank: number | null | undefined;
}

export async function loadModelRanking(limit: number) {
  const db = getDb();
  const [board, benchmarks] = await Promise.all([
    getArenaLeaderboard(db, 'lmarena', 'text', limit),
    // 同一个模型的不同档位各占一行，多取一些才凑得出足够多不同的模型
    getLlmBenchmarks(db, limit * 8),
  ]);
  const top = benchmarks ? topDistinctModels(benchmarks.rows, limit) : [];
  const arenaLeader = board?.rows[0]?.modelName ?? null;
  if (top.length > 0) {
    return {
      source: 'aa' as const,
      note: 'Artificial Analysis · 智能指数',
      arenaLeader,
      rows: top.map((row): RankingRow => ({
        key: row.modelId,
        name: row.baseName,
        maker: row.creator,
        score: row.intelligenceIndex ?? 0,
        text: (row.intelligenceIndex ?? 0).toFixed(1),
        rank: row.rank,
        previousRank: row.previousRank,
      })),
    };
  }
  return {
    source: 'lmarena' as const,
    note: 'LMArena · 文本',
    arenaLeader,
    rows: (board?.rows ?? []).map((row): RankingRow => ({
      key: row.modelName,
      name: row.modelName,
      maker: row.organization,
      score: row.rating,
      text: String(Math.round(row.rating)),
      rank: row.rank,
      previousRank: row.previousRank,
    })),
  };
}

export async function loadRecentEarnings(limit: number) {
  const today = shanghaiDay(new Date());
  const slugs = await earningsDomainSlugs();
  return listEarningsReports(getDb(), shiftDay(today, -EARNINGS_WINDOW_DAYS), slugs, limit);
}

export async function loadLatestLicenseBatch() {
  const batches = await listLicenseBatches(getDb(), 6);
  const batch = batches.find((row) => row.subject === '国产') ?? batches[0];
  const other = batches.find((row) => row.id !== batch?.id && row.date === batch?.date);
  return { batch, other };
}

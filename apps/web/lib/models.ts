import type { LlmBenchmarks } from '@sheepfold/db';
import { llmBaseName } from '@sheepfold/domain';

export function topDistinctModels(rows: LlmBenchmarks['rows'], count: number) {
  const seen = new Set<string>();
  const top: (LlmBenchmarks['rows'][number] & { baseName: string })[] = [];
  for (const row of rows) {
    const baseName = llmBaseName(row.name);
    if (row.intelligenceIndex === null || seen.has(baseName)) continue;
    seen.add(baseName);
    top.push({ ...row, baseName });
    if (top.length === count) break;
  }
  return top;
}

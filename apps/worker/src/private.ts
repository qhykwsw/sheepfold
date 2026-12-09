import { existsSync } from 'node:fs';
import type { MiniGameChart, MiniGameListingInput, MiniGameSampleInput } from '@sheepfold/domain';
import type { FetchContext } from '@sheepfold/sources';

// 私有部分只从这个文件取公开代码，它用到的包整个从这里转出去，免得它进包清单和锁文件
export * as domain from '@sheepfold/domain';
export * as sources from '@sheepfold/sources';
export { z } from 'zod';

export type TaptapChart = Extract<MiniGameChart, `taptap:${string}`>;

export interface TaptapChartEntry {
  rank: number;
  listing: MiniGameListingInput;
  sample: MiniGameSampleInput;
}

export interface TaptapClient {
  readonly requests: number;
  fetchChart(
    chart: TaptapChart,
  ): Promise<{ chart: TaptapChart; entries: TaptapChartEntry[]; seen: number }>;
  fetchDevelopers(ids: readonly string[]): Promise<Map<string, string>>;
}

export interface TaptapApp {
  id: number;
  title: string;
  developers: string[];
  bannerUrl: string | null;
  iconUrl: string | null;
  url: string;
}

export interface TaptapSource {
  charts: readonly TaptapChart[];
  createClient(ctx: FetchContext, options?: { pauseMs?: number }): TaptapClient;
  searchApps(keyword: string, ctx: FetchContext): Promise<TaptapApp[]>;
}

export interface PrivateWorker {
  taptap: TaptapSource;
}

const ENTRY = new URL('../../../private/worker.ts', import.meta.url);

export async function loadPrivateWorker(): Promise<PrivateWorker | null> {
  if (!existsSync(ENTRY)) return null;
  return (await import(ENTRY.href)) as PrivateWorker;
}

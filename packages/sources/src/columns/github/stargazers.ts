import { z } from 'zod';
import { SourceFetchError } from '../../errors';
import type { FetchContext } from '../../http';
import { readJson } from '../competitions/shared';
import { githubRest, repoPath } from './client';

// 接口一页最多 30 周
const WEEKS_PER_PAGE = 30;
const DEFAULT_MAX_PAGES = 1;
const DAY_MS = 24 * 3600_000;

const StarHistory = z.array(
  z.object({
    week: z.number().int(),
    total: z.number().int(),
    days: z.array(z.number().int()).max(7),
  }),
);
type StarHistory = z.infer<typeof StarHistory>;

export interface StarHistoryPage {
  count: number;
  done: boolean;
}

function countWeeks(weeks: StarHistory, since: Date): StarHistoryPage {
  let count = 0;
  for (const { week, days } of weeks) {
    const weekStart = week * 1000;
    days.forEach((stars, day) => {
      // 从 since 之后开始的那些天才算，since 当天不算
      if (weekStart + day * DAY_MS >= since.getTime()) count += stars;
    });
    if (weekStart <= since.getTime()) return { count, done: true };
  }
  return { count, done: weeks.length < WEEKS_PER_PAGE };
}

export function parseGithubStarHistory(body: string, since: Date): StarHistoryPage {
  return countWeeks(readJson('GitHub 加星历史', StarHistory, body), since);
}

// /stargazers 只对仓库的管理员和协作者开放，所以用 /stargazers/history
export async function countGithubStarsSince(
  fullName: string,
  since: Date,
  ctx: FetchContext,
  token: string,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<number | null> {
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const params = new URLSearchParams({ per_page: String(WEEKS_PER_PAGE), page: String(page) });
    const body = await githubRest(
      `/repos/${repoPath(fullName)}/stargazers/history?${params}`,
      ctx,
      token,
    );
    if (body === null) throw new SourceFetchError('http', `GitHub 上没有仓库 ${fullName}`);
    const { count, done } = parseGithubStarHistory(body, since);
    total += count;
    if (done) return total;
  }
  return null;
}

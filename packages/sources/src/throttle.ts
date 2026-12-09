import PQueue from 'p-queue';

const HOST_INTERVALS: Record<string, number> = {
  'reddit.com': 60_000, // 并发或间隔过短会返回 429
  'arxiv.org': 3_000, // 官方要求每 3 秒最多 1 次
  'sec.gov': 5_000, // 官方上限每秒 10 次，但连续请求偶尔返回 503，各公司的信源又是同时到点
  'store.steampowered.com': 1_500, // appdetails 约每 5 分钟 200 次
  'steamcommunity.com': 10_000, // 关注数接口连续请求几十次后开始返回空
};
const DEFAULT_INTERVAL_MS = 1_000;

export type Throttle = <T>(url: string, task: () => Promise<T>) => Promise<T>;

export function createHostThrottle(intervals: Record<string, number> = HOST_INTERVALS): Throttle {
  const queues = new Map<string, PQueue>();
  return (url, task) => {
    const host = new URL(url).host;
    let queue = queues.get(host);
    if (!queue) {
      const matched = Object.keys(intervals).find(
        (suffix) => host === suffix || host.endsWith(`.${suffix}`),
      );
      queue = new PQueue({
        concurrency: 1,
        intervalCap: 1,
        interval: matched ? intervals[matched]! : DEFAULT_INTERVAL_MS,
      });
      queues.set(host, queue);
    }
    return queue.add(task);
  };
}

// 不依赖 pg-boss，前台也能引用
import { agentTaskSubject, type ActiveItemStage, type AgentTask } from '@sheepfold/domain';

export const QUEUES = {
  scheduleTick: 'schedule-tick',
  fetchSource: 'fetch-source',
  dispatchItems: 'dispatch-items',
  itemExtract: 'item-extract',
  itemEnrich: 'item-enrich',
  itemEmbed: 'item-embed',
  clusterItems: 'cluster-items',
  refreshBuzz: 'refresh-buzz',
  dailyBrief: 'daily-brief',
  topics: 'topics',
  wechatRefresh: 'wechat-refresh',
  linkAccounts: 'link-accounts',
  refreshColumn: 'refresh-column',
  // 队列名沿用最早的 indie-games，改名要迁 pg-boss 里的定时和任务
  games: 'indie-games',
  oss: 'oss-projects',
  steamCatalog: 'steam-catalog',
  miniGames: 'mini-games',
  pcPartBrowse: 'pc-part-browse',
  agentTask: 'agent-task',
  agentSweep: 'agent-sweep',
  trendSweep: 'agent-trend-sweep',
  pcPartSweep: 'agent-pc-part-sweep',
  demoSync: 'demo-sync',
} as const;

export const STAGE_QUEUES = {
  extract: QUEUES.itemExtract,
  enrich: QUEUES.itemEnrich,
  embed: QUEUES.itemEmbed,
} as const satisfies Record<ActiveItemStage, string>;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export function agentTaskKey(task: AgentTask): string {
  return `${task.kind}:${agentTaskSubject(task) ?? ''}`;
}

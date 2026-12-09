// 不依赖 pg-boss，前台也能引用
import { PC_PART_BROWSE_SLOTS, PC_PART_TICK_MINUTES } from '@sheepfold/domain';
import { agentTaskKey, QUEUES, type QueueName } from './names';

export interface Schedule {
  queue: QueueName;
  key: string;
  cron: string;
  data: object;
  shanghai: boolean;
  singletonKey?: string;
  runner: 'worker' | 'agent';
  staleHours?: number;
}

// 微信读书通道每次只能取到最新一篇，轮得勤才少漏文章
export const WECHAT_REFRESH_MINUTES = 5;

const every = (queue: QueueName, cron: string): Schedule => ({
  queue,
  key: '',
  cron,
  data: {},
  shanghai: false,
  runner: 'worker',
});

export const SCHEDULES = {
  scheduleTick: every(QUEUES.scheduleTick, '* * * * *'),
  dispatchItems: every(QUEUES.dispatchItems, '* * * * *'),
  clusterItems: every(QUEUES.clusterItems, '* * * * *'),
  topics: every(QUEUES.topics, '*/5 * * * *'),
  refreshBuzz: every(QUEUES.refreshBuzz, '*/10 * * * *'),
  wechatRefresh: every(QUEUES.wechatRefresh, `*/${WECHAT_REFRESH_MINUTES} * * * *`),
  linkX: {
    queue: QUEUES.linkAccounts,
    key: 'x',
    cron: '20 10 * * *',
    data: { platform: 'x' },
    shanghai: true,
    runner: 'worker',
  },
  linkWechat: {
    queue: QUEUES.linkAccounts,
    key: 'wechat',
    cron: '40 10 * * *',
    data: { platform: 'wechat' },
    shanghai: true,
    runner: 'worker',
  },

  briefFinal: {
    queue: QUEUES.dailyBrief,
    key: '',
    cron: '30 7 * * *',
    data: {},
    shanghai: true,
    runner: 'worker',
  },
  briefPartial: {
    queue: QUEUES.dailyBrief,
    key: 'partial',
    cron: '0 10-22/2 * * *',
    data: { partial: true },
    shanghai: true,
    runner: 'worker',
  },

  rankings: column('rankings', '5 */6 * * *', 6),
  competitions: column('competitions', '10 4 * * *', 24),
  giveaways: column('giveaways', '20 * * * *', 1),
  licenses: column('licenses', '40 */6 * * *', 6),
  earnings: column('earnings', '50 */3 * * *', 3),
  mobileRevenue: column('mobile_revenue', '25 */4 * * *', 4),
  gamesRefresh: task(QUEUES.games, 'refresh', '25 */6 * * *', 6),
  gamesPlayers: task(QUEUES.games, 'players', '10 * * * *', 1),
  gamesFollowers: task(QUEUES.games, 'followers', '30 * * * *', 1),
  // B 站有风控，每天只搜一轮
  gamesBilibili: task(QUEUES.games, 'bilibili', '0 4 * * *', 24),
  oss: {
    queue: QUEUES.oss,
    key: '',
    cron: '20 6 * * *',
    data: {},
    shanghai: true,
    singletonKey: 'oss',
    runner: 'worker',
    staleHours: 24,
  },
  steamCatalog: {
    queue: QUEUES.steamCatalog,
    key: '',
    cron: '30 2 * * *',
    data: {},
    shanghai: true,
    singletonKey: 'steam-catalog',
    runner: 'worker',
    staleHours: 24,
  },
  miniTaptap: task(QUEUES.miniGames, 'taptap', '15 */3 * * *', 3),
  miniGravity: task(QUEUES.miniGames, 'gravity', '45 */6 * * *', 6),
  demoSync: every(QUEUES.demoSync, '35 * * * *'),

  agentSweep: { ...every(QUEUES.agentSweep, '15 * * * *'), runner: 'agent' },
  findCompetitions: agentTask('find_competitions', '0 5 * * *'),
  maintainTopics: agentTask('maintain_topics', '30 6 * * *'),
  reviewEvents: agentTask('review_events', '0 7 * * *'),
  trendSweep: {
    queue: QUEUES.trendSweep,
    key: '',
    cron: '0 8 * * 1',
    data: {},
    shanghai: true,
    runner: 'agent',
  },
  pcPartBrowse: {
    queue: QUEUES.pcPartBrowse,
    key: '',
    cron: `*/${PC_PART_TICK_MINUTES} ${Math.floor(PC_PART_BROWSE_SLOTS[0].from / 60)}-${Math.floor((PC_PART_BROWSE_SLOTS.at(-1)!.to - 1) / 60)} * * *`,
    data: {},
    shanghai: true,
    singletonKey: 'browse',
    runner: 'agent',
    staleHours: 12,
  },
  pcPartSweep: {
    queue: QUEUES.pcPartSweep,
    key: '',
    cron: '15 23 * * *',
    data: {},
    shanghai: true,
    runner: 'agent',
  },
} as const satisfies Record<string, Schedule>;

function column(name: string, cron: string, staleHours: number): Schedule {
  return {
    queue: QUEUES.refreshColumn,
    key: name,
    cron,
    data: { column: name },
    shanghai: true,
    singletonKey: name,
    runner: 'worker',
    staleHours,
  };
}

function task(queue: QueueName, name: string, cron: string, staleHours: number): Schedule {
  return {
    queue,
    key: name,
    cron,
    data: { task: name },
    shanghai: true,
    singletonKey: name,
    runner: 'worker',
    staleHours,
  };
}

function agentTask(
  kind: 'find_competitions' | 'maintain_topics' | 'review_events',
  cron: string,
): Schedule {
  return {
    queue: QUEUES.agentTask,
    key: kind,
    cron,
    data: { kind },
    shanghai: true,
    singletonKey: agentTaskKey({ kind }),
    runner: 'agent',
  };
}

export function scheduleTask(schedule: Schedule): string {
  const data = schedule.data as { column?: string; task?: string };
  return data.column ?? data.task ?? '';
}

export function clockOf(cron: string): string | null {
  const [m, h] = cron.split(' ');
  if (!h || !m || !/^\d+$/.test(h) || !/^\d+$/.test(m)) return null;
  return `${h}:${m.padStart(2, '0')}`;
}

export function cadenceOf(cron: string | undefined): string {
  if (!cron) return '';
  const [m, h, , , dow] = cron.split(' ');
  if (h?.startsWith('*/')) return `每 ${h.slice(2)} 小时`;
  if (m?.startsWith('*/') && h?.includes('-')) {
    const ranges = h.split(',').map((range) => {
      const [from, to] = range.split('-');
      return `${from}–${Number(to) + 1}`;
    });
    return `${ranges.join('、')} 点每 ${m.slice(2)} 分钟`;
  }
  if (h === '*') return m?.startsWith('*/') ? `每 ${m.slice(2)} 分钟` : '每小时';
  if (h?.includes('-') && h.includes('/') && m && /^\d+$/.test(m)) {
    const [range, step] = h.split('/');
    const [from, to] = range!.split('-');
    return `${from}–${to} 点每 ${step} 小时`;
  }
  const at = clockOf(cron);
  if (at) return dow && dow !== '*' ? `每周${'日一二三四五六'[Number(dow)]} ${at}` : `每天 ${at}`;
  return cron;
}

import { AgentTask } from '@sheepfold/domain';
import { describe, expect, it } from 'vitest';
import {
  cadenceOf,
  clockOf,
  ColumnJob,
  DailyBriefJob,
  GamesJob,
  LinkAccountsJob,
  MiniGamesJob,
  QUEUES,
  SCHEDULES,
  type QueueName,
} from '../src/index';

const JOB_SCHEMAS: Partial<Record<QueueName, { parse: (data: unknown) => unknown }>> = {
  [QUEUES.refreshColumn]: ColumnJob,
  [QUEUES.games]: GamesJob,
  [QUEUES.miniGames]: MiniGamesJob,
  [QUEUES.linkAccounts]: LinkAccountsJob,
  [QUEUES.dailyBrief]: DailyBriefJob,
  [QUEUES.agentTask]: AgentTask,
};

const minutes = (cron: string) => {
  const at = clockOf(cron);
  if (!at) throw new Error(`${cron} 不是每天固定时刻`);
  const [h, m] = at.split(':').map(Number);
  return h! * 60 + m!;
};

describe('SCHEDULES', () => {
  const all = Object.entries(SCHEDULES);

  it('定时投递的数据过得了收任务时的校验', () => {
    for (const [name, schedule] of all) {
      const schema = JOB_SCHEMAS[schedule.queue];
      if (schema) expect(() => schema.parse(schedule.data), name).not.toThrow();
      else expect(schedule.data, name).toEqual({});
    }
  });

  it('同一队列里的 key 不重复', () => {
    const keys = all.map(([, s]) => `${s.queue} ${s.key}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('有先后依赖的任务按顺序排', () => {
    const at = (schedule: { cron: string }) => minutes(schedule.cron);
    // agent 联网收录 AI 比赛前要先看平台那一路已经收了哪些
    expect(at(SCHEDULES.competitions)).toBeLessThan(at(SCHEDULES.findCompetitions));
    // 简报终版要用维护好的话题和巡检过的事件
    expect(at(SCHEDULES.maintainTopics)).toBeLessThan(at(SCHEDULES.reviewEvents));
    expect(at(SCHEDULES.reviewEvents)).toBeLessThan(at(SCHEDULES.briefFinal));
  });
});

describe('cadenceOf', () => {
  it.each([
    ['5 */6 * * *', '每 6 小时'],
    ['20 * * * *', '每小时'],
    ['*/10 * * * *', '每 10 分钟'],
    ['*/4 9-21 * * *', '9–22 点每 4 分钟'],
    ['*/5 8-10,18-21 * * *', '8–11、18–22 点每 5 分钟'],
    ['0 10-22/2 * * *', '10–22 点每 2 小时'],
    ['10 4 * * *', '每天 4:10'],
    ['0 22 * * 0', '每周日 22:00'],
  ])('%s → %s', (cron, text) => {
    expect(cadenceOf(cron)).toBe(text);
  });
});

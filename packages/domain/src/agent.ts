import { z } from 'zod';
import { PC_PART_BROWSE_MINUTES, PC_PART_BROWSE_PAGES } from './pc-parts';
import type { SourceConfig } from './source';

export const AGENT_TASK_KINDS = [
  'repair_source',
  'review_events',
  'maintain_topics',
  'write_trend',
  'find_competitions',
  'maintain_pc_parts',
  'browse_pc_parts',
] as const;
export type AgentTaskKind = (typeof AGENT_TASK_KINDS)[number];

export const AGENT_TASK_LABELS: Record<AgentTaskKind, string> = {
  repair_source: '修复信源',
  review_events: '巡检事件',
  maintain_topics: '维护话题',
  write_trend: '趋势解读',
  find_competitions: 'AI 比赛收录',
  maintain_pc_parts: '配件型号维护',
  browse_pc_parts: '配件采价',
};

export const AGENT_TIMEOUT_MINUTES = {
  repair_source: 25,
  review_events: 40,
  maintain_topics: 40,
  write_trend: 25,
  find_competitions: 40,
  maintain_pc_parts: 40,
  browse_pc_parts: PC_PART_BROWSE_MINUTES + 10,
} as const satisfies Record<AgentTaskKind, number>;
export const AGENT_WRAP_UP_MINUTES = 10;

export const AgentTask = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('repair_source'), slug: z.string().min(1) }),
  z.object({ kind: z.literal('review_events'), hours: z.number().int().positive().optional() }),
  z.object({ kind: z.literal('maintain_topics') }),
  z.object({
    kind: z.literal('write_trend'),
    topicId: z.number().int().positive(),
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    kind: z.literal('find_competitions'),
    clues: z.string().min(1).optional(),
  }),
  z.object({ kind: z.literal('maintain_pc_parts') }),
  z.object({
    kind: z.literal('browse_pc_parts'),
    limit: z.number().int().positive().max(PC_PART_BROWSE_PAGES).optional(),
    request: z.number().int().positive().optional(),
  }),
]);
export type AgentTask = z.infer<typeof AgentTask>;

export function agentTaskSubject(task: AgentTask): string | null {
  switch (task.kind) {
    case 'repair_source':
      return task.slug;
    case 'write_trend':
      return `${task.topicId}@${task.weekStart}`;
    default:
      return null;
  }
}

export const AGENT_RUN_STATUSES = ['running', 'succeeded', 'failed'] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const AgentReport = z.object({
  outcome: z.string().min(1),
  summary: z.string().default(''),
});
export type AgentReport = z.infer<typeof AgentReport>;

export const AGENT_OUTCOME_LABELS: Record<string, string> = {
  fixed: '已修复',
  not_fixed: '未能修复',
  transient: '临时故障',
  reviewed: '已巡检',
  updated: '已更新',
  written: '已撰写',
  no_change: '无需改动',
  needs_merge: '待合并',
  unknown: '未汇报',
};

export const REPAIR_COOLDOWN_HOURS = 24;
// 大多是对方临时故障，自己会好；连续抓不到这么久才派 agent 去修
export const REPAIR_AFTER_FAILING_HOURS = 24;

// 公众号和 X 时间线依赖人工登录的凭证，agent 修不了
export function agentRepairable(spec: SourceConfig): boolean {
  if (spec.kind === 'wechat') return false;
  if (spec.kind === 'rsshub' && spec.route.startsWith('/twitter/')) return false;
  return true;
}

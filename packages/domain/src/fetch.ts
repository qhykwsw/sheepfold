import { z } from 'zod';

export const FetchedItem = z.object({
  externalId: z.string().min(1),
  url: z.url(),
  title: z.string().min(1),
  summary: z.string().nullable(),
  content: z.string().nullable(),
  author: z.string().nullable(),
  publishedAt: z.date().nullable(),
  tags: z.array(z.string()).optional(),
  raw: z.unknown(),
});

export function canonicalItemKey(url: string): string | null {
  const arxiv = url.match(
    /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})(?:v\d+)?/i,
  );
  return arxiv ? `arxiv:${arxiv[1]}` : null;
}
export type FetchedItem = z.infer<typeof FetchedItem>;

export const FETCH_ERROR_KINDS = [
  'network',
  'http',
  'parse',
  'empty',
  'invalid',
  'unsupported',
] as const;
export type FetchErrorKind = (typeof FETCH_ERROR_KINDS)[number];

export const FETCH_ERROR_LABELS: Record<FetchErrorKind, string> = {
  network: '网络错误',
  http: 'HTTP 错误',
  parse: '解析失败',
  empty: '没有条目',
  invalid: '格式不符',
  unsupported: '未实现',
};

export const RUN_TRIGGERS = ['schedule', 'manual', 'agent'] as const;
export const RunTrigger = z.enum(RUN_TRIGGERS);
export type RunTrigger = z.infer<typeof RunTrigger>;

export const RUN_TRIGGER_LABELS: Record<RunTrigger, string> = {
  schedule: '定时',
  manual: '手动',
  agent: 'Agent',
};

export const RUN_STATUSES = ['running', 'succeeded', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

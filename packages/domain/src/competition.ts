import { z } from 'zod';

export const COMPETITION_KINDS = ['algorithm', 'academic', 'hackathon', 'aigc'] as const;
export type CompetitionKind = (typeof COMPETITION_KINDS)[number];

export const COMPETITION_KIND_LABELS: Record<CompetitionKind, string> = {
  algorithm: '算法与数据科学',
  academic: '学术挑战赛',
  hackathon: '黑客松与应用开发',
  aigc: 'AIGC 创作',
};

export const COMPETITION_PLATFORMS = [
  'kaggle',
  'tianchi',
  'xfyun',
  'devpost',
  'zindi',
  'evalai',
  'datafountain',
] as const;
export type CompetitionPlatform = (typeof COMPETITION_PLATFORMS)[number];

export const COMPETITION_PLATFORM_LABELS: Record<CompetitionPlatform, string> = {
  kaggle: 'Kaggle',
  tianchi: '天池',
  xfyun: '讯飞开放平台',
  devpost: 'Devpost',
  zindi: 'Zindi',
  evalai: 'EvalAI',
  datafountain: 'DataFountain',
};

export const COMPETITION_AGENT_SOURCE = 'agent';
export type CompetitionSource = CompetitionPlatform | typeof COMPETITION_AGENT_SOURCE;

export const COMPETITION_NEW_DAYS = 7;
export const COMPETITION_VERIFY_DAYS = 7;
export const COMPETITION_SOON_DAYS = 14;

// 是 PostgreSQL 的正则，不分大小写匹配
export const COMPETITION_CLUE_PATTERN =
  '(挑战赛|大赛|竞赛|黑客松|创作赛|征集|hackathon|competition|challenge|contest|bounty)';

export interface Competition {
  source: CompetitionSource;
  externalId: string;
  name: string;
  kind: CompetitionKind;
  organizer: string | null;
  platform: string | null;
  url: string;
  topics: string[];
  summaryZh: string | null;
  prize: string | null;
  prizeUsd: number | null;
  startsAt: Date | null;
  registrationDeadline: Date | null;
  submissionDeadline: Date | null;
  restrictions: string | null;
  needsReview: string | null;
}

export function competitionClosesAt(
  competition: Pick<Competition, 'registrationDeadline' | 'submissionDeadline'>,
): Date | null {
  return competition.registrationDeadline ?? competition.submissionDeadline;
}

const instant = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .nullable()
  .default(null);
const text = (max: number) => z.string().trim().min(1).max(max);

export const CompetitionInput = z
  .object({
    name: text(200),
    kind: z.enum(COMPETITION_KINDS),
    organizer: text(200).nullable().default(null),
    platform: text(100).nullable().default(null),
    url: z.url({ protocol: /^https?$/ }),
    topics: z.array(text(30)).max(6).default([]),
    summaryZh: text(120).nullable().default(null),
    prize: text(100).nullable().default(null),
    prizeUsd: z.number().nonnegative().nullable().default(null),
    startsAt: instant,
    registrationDeadline: instant,
    submissionDeadline: instant,
    restrictions: text(200).nullable().default(null),
    needsReview: text(300).nullable().default(null),
  })
  .refine((value) => value.registrationDeadline ?? value.submissionDeadline, {
    message: 'registrationDeadline 和 submissionDeadline 至少要有一个',
  });
export type CompetitionInput = z.infer<typeof CompetitionInput>;

export function canonicalCompetitionUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|spm$|from$|ref$|source$|share)/i.test(key)) parsed.searchParams.delete(key);
    }
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return url.trim();
  }
}

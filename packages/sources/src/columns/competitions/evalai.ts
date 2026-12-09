import type { Competition } from '@sheepfold/domain';
import { z } from 'zod';
import { httpGetText, type FetchContext } from '../../http';
import { finishCompetitions, instant, readJson, type CompetitionDraft } from './shared';

const LIST_URL = 'https://eval.ai/api/challenges/challenge/present/approved/public';
const MAX_PAGES = 5;

const Challenge = z.object({
  id: z.number(),
  title: z.string(),
  start_date: z.string().nullish(),
  end_date: z.string().nullish(),
  creator: z.object({ team_name: z.string().nullish() }).nullish(),
  domain_name: z.string().nullish(),
  list_tags: z.array(z.string()).nullish(),
  has_prize: z.boolean().nullish(),
  is_registration_open: z.boolean().nullish(),
});
type Challenge = z.infer<typeof Challenge>;

const ListResponse = z.object({
  results: z.array(Challenge),
  next: z.string().nullish(),
});

function toDrafts(challenges: Challenge[]): CompetitionDraft[] {
  return challenges
    .filter((challenge) => challenge.is_registration_open !== false)
    .map((challenge) => ({
      externalId: String(challenge.id),
      name: challenge.title,
      url: `https://eval.ai/web/challenges/challenge-page/${challenge.id}/overview`,
      organizer: challenge.creator?.team_name,
      topics: [challenge.domain_name, ...(challenge.list_tags ?? [])],
      prize: { prize: challenge.has_prize ? '有奖金' : null, prizeUsd: null },
      startsAt: instant(challenge.start_date),
      registrationDeadline: null,
      submissionDeadline: instant(challenge.end_date),
    }));
}

export function parseEvalaiCompetitions(body: string, now: Date): Competition[] {
  const { results } = readJson('EvalAI', ListResponse, body);
  return finishCompetitions('evalai', 'academic', toDrafts(results), now);
}

export async function fetchEvalaiCompetitions(
  ctx: FetchContext,
  now: Date,
): Promise<Competition[]> {
  const challenges: Challenge[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await httpGetText(`${LIST_URL}?page=${page}`, ctx);
    const { results, next } = readJson('EvalAI', ListResponse, body);
    challenges.push(...results);
    if (!next) break;
  }
  return finishCompetitions('evalai', 'academic', toDrafts(challenges), now);
}

import { Badge } from '@sheepfold/ui/components/badge';
import { cn } from '@sheepfold/ui/lib/utils';
import { listOpenCompetitions, type CompetitionCard } from '@sheepfold/db';
import {
  COMPETITION_KIND_LABELS,
  COMPETITION_KINDS,
  COMPETITION_NEW_DAYS,
  COMPETITION_SOON_DAYS,
  type CompetitionKind,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { QueryTabs } from '@/components/query-tabs';
import { SectionHeading } from '@/components/section-heading';
import { countdown, daysLeft } from '@/lib/competitions';
import { getDb } from '@/lib/server';
import { deadlineTime } from '@/lib/time';

export const metadata: Metadata = { title: 'AI 比赛' };
export const dynamic = 'force-dynamic';

const KIND_OPTIONS = [
  { value: 'all', label: '全部' },
  ...COMPETITION_KINDS.map((kind) => ({ value: kind, label: COMPETITION_KIND_LABELS[kind] })),
];
const DIGEST_SIZE = 8;

function CompetitionLink({ competition }: { competition: CompetitionCard }) {
  return (
    <a href={competition.url} target="_blank" rel="noreferrer" className="hl">
      {competition.name}
    </a>
  );
}

function DigestRow({
  lead,
  urgent,
  competition,
  tail,
}: {
  lead: string;
  urgent?: boolean;
  competition: CompetitionCard;
  tail: string;
}) {
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-baseline gap-3 py-2 text-sm">
      <span
        className={cn(
          'text-[0.8125rem] font-semibold tabular-nums',
          urgent ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {lead}
      </span>
      <span className="truncate font-medium">
        <CompetitionLink competition={competition} />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">{tail}</span>
    </li>
  );
}

function CompetitionRow({ competition, now }: { competition: CompetitionCard; now: Date }) {
  const days = daysLeft(competition, now);
  const upcoming = competition.startsAt !== null && competition.startsAt > now;
  const fresh =
    now.getTime() - competition.firstSeenAt.getTime() < COMPETITION_NEW_DAYS * 86_400_000;
  const host = [competition.organizer, competition.platform]
    .filter((value, index, list) => value && list.indexOf(value) === index)
    .join(' · ');
  return (
    <li className="grid gap-x-6 gap-y-1.5 py-4 md:grid-cols-[7.5rem_minmax(0,1fr)_9rem]">
      <div>
        <p
          className={cn(
            'text-lg leading-tight font-bold tabular-nums',
            days <= 3 ? 'text-destructive' : 'text-foreground',
          )}
        >
          {countdown(days)}
        </p>
        <p className="text-xs text-subtle-foreground">
          {competition.registrationDeadline ? '报名截止' : '提交截止'}
        </p>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-[1.125rem] leading-snug font-bold">
            <CompetitionLink competition={competition} />
            <ExternalLink className="ml-1 inline size-3 align-baseline text-subtle-foreground" />
          </h3>
          {fresh ? <Badge>新收录</Badge> : null}
          {upcoming ? <Badge variant="secondary">未开始</Badge> : null}
          {competition.needsReview ? <Badge variant="outline">待复核</Badge> : null}
        </div>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-subtle-foreground">
          <span>{COMPETITION_KIND_LABELS[competition.kind]}</span>
          {host ? <span>{host}</span> : null}
          {competition.topics.length > 0 ? <span>{competition.topics.join(' / ')}</span> : null}
        </p>
        {competition.summaryZh ? (
          <p className="mt-1.5 text-[0.90625rem] leading-[1.75] text-muted-foreground">
            {competition.summaryZh}
          </p>
        ) : null}
        <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-0.5 text-xs text-muted-foreground">
          {upcoming && competition.startsAt ? (
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">开放</dt>
              <dd className="tabular-nums">{deadlineTime(competition.startsAt, now)}</dd>
            </div>
          ) : null}
          {competition.registrationDeadline ? (
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">报名截止</dt>
              <dd className="tabular-nums">
                {deadlineTime(competition.registrationDeadline, now)}
              </dd>
            </div>
          ) : null}
          {competition.submissionDeadline ? (
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">提交截止</dt>
              <dd className="tabular-nums">{deadlineTime(competition.submissionDeadline, now)}</dd>
            </div>
          ) : null}
          {competition.restrictions ? (
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">参赛限制</dt>
              <dd>{competition.restrictions}</dd>
            </div>
          ) : null}
        </dl>
        {competition.needsReview ? (
          <p className="mt-1 text-xs text-subtle-foreground">待复核：{competition.needsReview}</p>
        ) : null}
      </div>
      <p className="text-sm font-semibold tabular-nums md:text-right">
        {competition.prize ?? <span className="font-normal text-subtle-foreground">—</span>}
      </p>
    </li>
  );
}

export default async function CompetitionsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>;
}) {
  const now = new Date();
  const [params, all] = await Promise.all([searchParams, listOpenCompetitions(getDb(), now)]);
  const kind = COMPETITION_KINDS.find((value) => value === params.kind) as
    CompetitionKind | undefined;
  const shown = kind ? all.filter((competition) => competition.kind === kind) : all;
  const soon = all.filter((competition) => daysLeft(competition, now) <= COMPETITION_SOON_DAYS);
  const richest = all
    .filter((competition) => competition.prizeUsd !== null && competition.prizeUsd > 0)
    .sort((a, b) => (b.prizeUsd ?? 0) - (a.prizeUsd ?? 0))
    .slice(0, DIGEST_SIZE);

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="AI 比赛"
        description={<>还能报名的 AI 比赛</>}
      />

      {all.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">比赛还在收录中。</p>
      ) : (
        <>
          <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
            <section>
              <SectionHeading
                title="两周内截止"
                aside={`${soon.length} 个${soon.length > DIGEST_SIZE ? `，列出最近的 ${DIGEST_SIZE} 个` : ''}`}
              />
              <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
                {soon.slice(0, DIGEST_SIZE).map((competition) => {
                  const days = daysLeft(competition, now);
                  return (
                    <DigestRow
                      key={competition.id}
                      lead={countdown(days)}
                      urgent={days <= 3}
                      competition={competition}
                      tail={competition.prize ?? '—'}
                    />
                  );
                })}
                {soon.length === 0 ? (
                  <li className="py-3 text-sm text-muted-foreground">两周内没有要截止的比赛</li>
                ) : null}
              </ul>
            </section>
            <section>
              <SectionHeading title="奖金最高" />
              <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
                {richest.map((competition) => (
                  <DigestRow
                    key={competition.id}
                    lead={competition.prize ?? ''}
                    competition={competition}
                    tail={`${countdown(daysLeft(competition, now))}截止`}
                  />
                ))}
                {richest.length === 0 ? (
                  <li className="py-3 text-sm text-muted-foreground">在办的比赛都没有现金奖</li>
                ) : null}
              </ul>
            </section>
          </div>

          <section>
            <SectionHeading size="lg" title="全部在办" aside={`${shown.length} 个`} />
            <div className="pt-4">
              <Suspense>
                <QueryTabs param="kind" options={KIND_OPTIONS} defaultValue="all" />
              </Suspense>
            </div>
            <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
              {shown.map((competition) => (
                <CompetitionRow key={competition.id} competition={competition} now={now} />
              ))}
              {shown.length === 0 ? (
                <li className="py-10 text-center text-sm text-muted-foreground">
                  这个类别眼下没有在办的比赛
                </li>
              ) : null}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

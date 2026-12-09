import { listGiveaways, listIndieGames, listOpenCompetitions } from '@sheepfold/db';
import {
  COLUMN_DOMAINS,
  COLUMN_PATHS,
  COMPETITION_SOON_DAYS,
  DEFAULT_RELEASE_WINDOW,
  earningsReportPath,
  gamePath,
  gameSignalText,
  isNewRelease,
  licenseBatchPath,
} from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { GameCover } from '@/components/game-cover';
import { coverOf } from '@/lib/games';
import { HotList } from '@/components/hot-list';
import { RankChange } from '@/components/rank-change';
import { FrameCard } from '@/components/frame-card';
import { SectionHeading } from '@/components/section-heading';
import { TopicMovers } from '@/components/topic-movers';
import { Yoy } from '@/components/yoy';
import { activeDomains } from '@/lib/domains';
import { loadLatestLicenseBatch, loadModelRanking, loadRecentEarnings } from '@/lib/column-digest';
import { countdown, daysLeft } from '@/lib/competitions';
import { getDb } from '@/lib/server';
import { relative } from '@/lib/time';

function Digest({
  href,
  title,
  note,
  children,
}: {
  href: string;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <FrameCard title={title} titleHref={href} aside={note}>
      <div className="py-1.5">{children}</div>
    </FrameCard>
  );
}

async function ColumnDigest() {
  const db = getDb();
  const now = new Date();
  const [ranking, competitions, giveaways, earnings, { batch }, indie, domains] = await Promise.all(
    [
      loadModelRanking(5),
      listOpenCompetitions(db, now),
      listGiveaways(db, now),
      loadRecentEarnings(3),
      loadLatestLicenseBatch(),
      listIndieGames(db, now),
      activeDomains(),
    ],
  );
  const active = new Set(domains.map((domain) => domain.slug));
  const games = indie.current
    .filter((game) => isNewRelease(game, DEFAULT_RELEASE_WINDOW, now))
    .slice(0, 3);

  const blocks: ReactNode[] = [];
  if (active.has(COLUMN_DOMAINS.rankings) && ranking.rows.length > 0) {
    blocks.push(
      <Digest key="models" href={COLUMN_PATHS.models} title="模型排行" note={ranking.note}>
        <ol className="text-[0.84375rem] tabular-nums">
          {ranking.rows.map((row, index) => (
            <li
              key={row.key}
              className="grid grid-cols-[1.25rem_minmax(0,1fr)_1.75rem_2.5rem] items-baseline py-[3px]"
            >
              <span className="pixel font-bold text-subtle-foreground">{index + 1}</span>
              <span className="truncate">{row.name}</span>
              <RankChange
                compact
                rank={row.rank}
                previousRank={row.previousRank}
                className="text-right text-[0.6875rem]"
              />
              <span className="text-right font-semibold text-muted-foreground">{row.text}</span>
            </li>
          ))}
        </ol>
      </Digest>,
    );
  }
  const closing = competitions
    .filter((competition) => daysLeft(competition, now) <= COMPETITION_SOON_DAYS)
    .slice(0, 5);
  if (active.has(COLUMN_DOMAINS.competitions) && closing.length > 0) {
    blocks.push(
      <Digest key="competitions" href={COLUMN_PATHS.competitions} title="AI 比赛" note="两周内截止">
        <ul className="text-[0.84375rem]">
          {closing.map((competition) => {
            const days = daysLeft(competition, now);
            return (
              <li
                key={competition.id}
                className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-baseline gap-2 py-[3px]"
              >
                <span
                  className={cn(
                    'text-[0.75rem] font-semibold tabular-nums',
                    days <= 3 ? 'text-destructive' : 'text-subtle-foreground',
                  )}
                >
                  {countdown(days)}
                </span>
                <span className="truncate">{competition.name}</span>
                <span className="text-[0.75rem] font-semibold text-muted-foreground tabular-nums">
                  {competition.prize ?? ''}
                </span>
              </li>
            );
          })}
        </ul>
      </Digest>,
    );
  }
  if (active.has(COLUMN_DOMAINS.indie) && games.length > 0) {
    blocks.push(
      <Digest key="indie" href={COLUMN_PATHS.indie} title="独立游戏" note="当前热点里的新作">
        <ul className="flex flex-col gap-2.5">
          {games.map((game) => (
            <li key={game.id} className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3">
              <GameCover game={coverOf(game)} size="sm" className="w-24" />
              <div className="min-w-0">
                <Link
                  href={gamePath({ id: game.id, kind: 'indie' })}
                  className="block truncate text-sm font-bold link-ul"
                >
                  {game.nameZh ?? game.name}
                </Link>
                <p className="truncate text-xs text-subtle-foreground tabular-nums">
                  {game.signals
                    .filter((signal) => signal.qualified)
                    .slice(0, 2)
                    .map((signal) => gameSignalText(signal.signal, signal.value))
                    .join(' · ')}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Digest>,
    );
  }
  if (active.has(COLUMN_DOMAINS.giveaways) && giveaways.active.length > 0) {
    blocks.push(
      <Digest
        key="freebies"
        href={COLUMN_PATHS.freebies}
        title="喜加一"
        note={`${giveaways.active.length} 款正在免费`}
      >
        <ul className="text-[0.84375rem]">
          {giveaways.active.slice(0, 3).map((giveaway) => (
            <li
              key={giveaway.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-[3px]"
            >
              <span className="truncate">
                {giveaway.title}
                <span className="ml-2 text-xs text-subtle-foreground">
                  {giveaway.platforms.split(',')[0]?.trim()}
                </span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {giveaway.endsAt ? `${relative(giveaway.endsAt)}截止` : '截止时间未公布'}
              </span>
            </li>
          ))}
        </ul>
      </Digest>,
    );
  }
  if (earnings.length > 0) {
    blocks.push(
      <Digest key="earnings" href={COLUMN_PATHS.earnings} title="财报" note="最近的财报">
        <ul className="text-[0.84375rem]">
          {earnings.map((report) => (
            <li
              key={report.id}
              className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-baseline gap-x-2 py-[3px]"
            >
              <span className="text-xs text-subtle-foreground tabular-nums">
                {report.disclosedOn.slice(5)}
              </span>
              <Link href={earningsReportPath(report.id)} className="truncate link-ul">
                {report.companyName}
                <span className="ml-1.5 text-xs text-subtle-foreground">{report.periodLabel}</span>
              </Link>
              <Yoy value={report.revenueYoy} className="text-xs" />
            </li>
          ))}
        </ul>
      </Digest>,
    );
  }
  if (active.has(COLUMN_DOMAINS.licenses) && batch) {
    blocks.push(
      <Digest key="licenses" href={COLUMN_PATHS.licenses} title="版号" note="最近一批">
        <Link
          href={licenseBatchPath(batch.id)}
          className="grid grid-cols-[3rem_minmax(0,1fr)] items-baseline py-[3px] text-[0.84375rem] link-ul"
        >
          <span className="text-xs text-subtle-foreground tabular-nums">{batch.date.slice(5)}</span>
          <span className="truncate">
            {batch.title}
            <span className="ml-2 text-xs text-subtle-foreground tabular-nums">
              {batch.count} 款
            </span>
          </span>
        </Link>
      </Digest>,
    );
  }
  if (blocks.length === 0) return null;
  return (
    <section className="flex flex-col gap-5">
      <SectionHeading title="专栏" aside="全部" href="/columns" />
      {blocks}
    </section>
  );
}

export function HomeRail() {
  return (
    <aside className="flex flex-col gap-8">
      <HotList />
      <TopicMovers />
      <ColumnDigest />
    </aside>
  );
}

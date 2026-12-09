import { Badge } from '@sheepfold/ui/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import {
  getArenaLeaderboard,
  getLlmBenchmarks,
  hasLlmBenchmarks,
  type ArenaLeaderboard,
} from '@sheepfold/db';
import {
  AA_MEDIA_ARENA_LABELS,
  AA_MEDIA_ARENAS,
  ARENA_LABELS,
  ARENAS,
  RANKING_SOURCE_LABELS,
  RANKING_SOURCES,
  type AaMediaArena,
  type Arena,
  type RankingSource,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LlmBenchmarksTable } from '@/components/llm-benchmarks-table';
import { QueryTabs } from '@/components/query-tabs';
import { RankChange } from '@/components/rank-change';
import { getDb } from '@/lib/server';
import { PageHeader } from '@/components/page-header';
import { cadenceOf, SCHEDULES } from '@sheepfold/queue/schedules';

export const metadata: Metadata = { title: '模型排行' };
export const dynamic = 'force-dynamic';

const SOURCE_OPTIONS = RANKING_SOURCES.map((source) => ({
  value: source,
  label: RANKING_SOURCE_LABELS[source],
}));
const LMARENA_OPTIONS = ARENAS.map((arena) => ({ value: arena, label: ARENA_LABELS[arena] }));
const AA_OPTIONS = [
  { value: 'llm', label: '大模型' },
  ...AA_MEDIA_ARENAS.map((arena) => ({ value: arena, label: AA_MEDIA_ARENA_LABELS[arena] })),
];

function LeaderboardTable({ board, votesLabel }: { board: ArenaLeaderboard; votesLabel: string }) {
  const hasVotes = board.rows.some((row) => row.votes !== null);
  // 从最低分再往下留一点作零点，免得最后一名没有条
  const ratings = board.rows.map((row) => row.rating);
  const top = Math.max(...ratings);
  const floor = Math.min(...ratings) - (top - Math.min(...ratings)) * 0.12 - 1;
  return (
    <div className="frame overflow-hidden [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
      <Table>
        <TableHeader className="bg-brand [&_th]:font-bold [&_th]:text-foreground [&_tr]:border-b-[2.5px] [&_tr]:border-foreground">
          <TableRow>
            <TableHead className="w-12 text-right">排名</TableHead>
            <TableHead className="w-12">变化</TableHead>
            <TableHead>模型</TableHead>
            <TableHead>机构</TableHead>
            <TableHead className="text-right">评分</TableHead>
            {hasVotes ? <TableHead className="text-right">{votesLabel}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {board.rows.map((row) => (
            <TableRow key={row.modelName}>
              <TableCell className="text-right font-medium tabular-nums">{row.rank}</TableCell>
              <TableCell className="text-xs tabular-nums">
                <RankChange rank={row.rank} previousRank={row.previousRank} />
              </TableCell>
              <TableCell className="font-medium">
                {row.modelName}
                {row.license && row.license !== 'Proprietary' ? (
                  <Badge variant="outline" className="ml-2">
                    开放权重
                  </Badge>
                ) : null}
              </TableCell>
              <TableCell className="text-muted-foreground">{row.organization ?? '—'}</TableCell>
              <TableCell className="text-right tabular-nums">
                <span className="mr-3 hidden h-[5px] w-28 overflow-hidden rounded-full bg-border align-middle md:inline-block">
                  <span
                    className="block h-full rounded-full bg-foreground/70"
                    style={{
                      width: `${Math.round(((row.rating - floor) / (top - floor)) * 100)}%`,
                    }}
                  />
                </span>
                {Math.round(row.rating)}
                {row.ratingLower !== null && row.ratingUpper !== null ? (
                  <span className="ml-1 text-xs text-muted-foreground">
                    ±{Math.round((row.ratingUpper - row.ratingLower) / 2)}
                  </span>
                ) : null}
              </TableCell>
              {hasVotes ? (
                <TableCell className="text-right text-muted-foreground tabular-nums">
                  {row.votes?.toLocaleString() ?? '—'}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Pending() {
  return <p className="py-16 text-center text-sm text-muted-foreground">榜单数据还在获取中。</p>;
}

async function LmarenaView({ arena }: { arena: Arena }) {
  const board = await getArenaLeaderboard(getDb(), 'lmarena', arena, 50);
  return (
    <>
      {board ? (
        <>
          <p className="text-sm text-muted-foreground">
            {ARENA_LABELS[arena]}榜 · {board.publishDate}
          </p>
          <LeaderboardTable board={board} votesLabel="票数" />
        </>
      ) : (
        <Pending />
      )}
    </>
  );
}

async function ArtificialAnalysisView({ view }: { view: 'llm' | AaMediaArena }) {
  const db = getDb();
  let content;
  if (view === 'llm') {
    const benchmarks = await getLlmBenchmarks(db, 100);
    content = benchmarks ? (
      <>
        <p className="text-sm text-muted-foreground">{benchmarks.day}</p>
        <LlmBenchmarksTable rows={benchmarks.rows} />
      </>
    ) : (
      <Pending />
    );
  } else {
    const board = await getArenaLeaderboard(db, 'artificial_analysis', view, 50);
    content = board ? (
      <>
        <p className="text-sm text-muted-foreground">
          {AA_MEDIA_ARENA_LABELS[view]}榜 · {board.publishDate}
        </p>
        <LeaderboardTable board={board} votesLabel="对战次数" />
      </>
    ) : (
      <Pending />
    );
  }
  return (
    <>
      {content}
      <p className="text-xs text-muted-foreground">
        数据来自{' '}
        <a
          href="https://artificialanalysis.ai/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Artificial Analysis
        </a>
        ，{cadenceOf(SCHEDULES.rankings.cron)}更新一次
      </p>
    </>
  );
}

export default async function ModelsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; arena?: string }>;
}) {
  const params = await searchParams;
  const requested = RANKING_SOURCES.find((value) => value === params.source);
  // 老链接只带榜单不带来源：LMArena 独有的榜单还是去 LMArena
  const lmarenaOnly =
    ARENAS.some((arena) => arena === params.arena) &&
    !AA_MEDIA_ARENAS.some((arena) => arena === params.arena);
  const fallback: RankingSource =
    lmarenaOnly || !(await hasLlmBenchmarks(getDb())) ? 'lmarena' : 'artificial_analysis';
  const source = requested ?? fallback;
  const lmarenaArena: Arena = ARENAS.includes(params.arena as Arena)
    ? (params.arena as Arena)
    : 'text';
  const aaView: 'llm' | AaMediaArena = AA_MEDIA_ARENAS.includes(params.arena as AaMediaArena)
    ? (params.arena as AaMediaArena)
    : 'llm';

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <PageHeader
          eyebrow={{ href: '/columns', label: '专栏' }}
          title="模型排行"
          description={<>大模型的评测、价格和速度，和真实用户的盲测排名</>}
        />
        <Suspense>
          <QueryTabs
            param="source"
            options={SOURCE_OPTIONS}
            defaultValue={fallback}
            resets={['arena']}
          />
        </Suspense>
        <Suspense>
          {source === 'lmarena' ? (
            <QueryTabs param="arena" options={LMARENA_OPTIONS} defaultValue="text" />
          ) : (
            <QueryTabs param="arena" options={AA_OPTIONS} defaultValue="llm" />
          )}
        </Suspense>
      </div>

      {source === 'lmarena' ? (
        <LmarenaView arena={lmarenaArena} />
      ) : (
        <ArtificialAnalysisView view={aaView} />
      )}
    </div>
  );
}

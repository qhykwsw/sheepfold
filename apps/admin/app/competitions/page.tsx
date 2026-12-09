import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import { cn } from '@sheepfold/ui/lib/utils';
import { listOpenCompetitions } from '@sheepfold/db';
import {
  COMPETITION_AGENT_SOURCE,
  COMPETITION_KIND_LABELS,
  COMPETITION_PLATFORM_LABELS,
  type CompetitionPlatform,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import { CompetitionVisibleSwitch } from '@/components/competition-actions';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Empty, Panel } from '@/components/console/panel';
import { Pill } from '@/components/console/pill';
import { StatTile } from '@/components/console/stat-tile';
import { RelativeTime } from '@/components/status';
import { clock, dayOf, int, md } from '@/lib/format';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: 'AI 比赛' };
export const dynamic = 'force-dynamic';

const closes = (date: Date | null) => (date ? `${md(dayOf(date))} ${clock(date)}` : '—');

const sourceLabel = (source: string) =>
  source === COMPETITION_AGENT_SOURCE
    ? 'agent 收录'
    : (COMPETITION_PLATFORM_LABELS[source as CompetitionPlatform] ?? source);

export default async function CompetitionsPage() {
  const rows = await listOpenCompetitions(getDb(), new Date(), true);
  const review = rows.filter((row) => row.needsReview && !row.hidden).length;
  const hidden = rows.filter((row) => row.hidden).length;
  const byAgent = rows.filter((row) => row.source === COMPETITION_AGENT_SOURCE).length;
  const tile = 'col-span-6 xl:col-span-3';

  return (
    <PageShell
      title="AI 比赛"
      desc="还没截止的比赛。固定平台上的每天由程序抓取，其余由 agent 联网收录，不经人工审核；关掉右边的开关就从前台隐藏，之后不会再被加回来"
    >
      <CardGrid>
        <StatTile className={tile} label="还没截止" value={int(rows.length)} />
        <StatTile
          className={tile}
          label="agent 收录的"
          value={int(byAgent)}
          foot={`平台抓取的 ${int(rows.length - byAgent)} 个`}
        />
        <StatTile
          className={tile}
          label="待复核"
          value={int(review)}
          tone={review > 0 ? 'warn' : undefined}
          foot="没能用主办方页面核实"
        />
        <StatTile className={tile} label="已隐藏" value={int(hidden)} />
      </CardGrid>
      <Panel flush className="overflow-hidden">
        {rows.length === 0 ? (
          <Empty>还没有收录到比赛</Empty>
        ) : (
          <>
            <Table className="max-md:hidden">
              <TableHeader>
                <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
                  <TableHead className="pl-5">比赛</TableHead>
                  <TableHead>类别</TableHead>
                  <TableHead>来源</TableHead>
                  <TableHead>截止（北京时间）</TableHead>
                  <TableHead className="text-right">奖金</TableHead>
                  <TableHead>上次核对</TableHead>
                  <TableHead className="pr-5 text-right">显示</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.id}
                    className={cn('[&>td]:py-2.5', row.hidden && 'opacity-50')}
                  >
                    <TableCell className="max-w-md pl-5 whitespace-normal">
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {row.name}
                      </a>
                      {row.needsReview ? (
                        <p className="mt-0.5 text-xs text-warn">待复核：{row.needsReview}</p>
                      ) : null}
                      {row.restrictions ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{row.restrictions}</p>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Pill tone="outline">{COMPETITION_KIND_LABELS[row.kind]}</Pill>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {sourceLabel(row.source)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono tabular-nums">{closes(row.closesAt)}</span>
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        {row.registrationDeadline ? '报名' : '提交'}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-40 text-right whitespace-normal tabular-nums">
                      {row.prize ?? '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <RelativeTime date={row.verifiedAt} />
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <CompetitionVisibleSwitch id={row.id} name={row.name} hidden={row.hidden} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <ul className="[&>li+li]:rule-dots md:hidden">
              {rows.map((row) => (
                <li key={row.id} className={cn('flex gap-3 px-3 py-3', row.hidden && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <a href={row.url} target="_blank" rel="noreferrer" className="font-medium">
                      {row.name}
                    </a>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <Pill tone="outline">{COMPETITION_KIND_LABELS[row.kind]}</Pill>
                      <span>{sourceLabel(row.source)}</span>
                      <span>
                        {row.registrationDeadline ? '报名' : '提交'}截止{' '}
                        <b className="font-mono font-medium text-foreground">
                          {closes(row.closesAt)}
                        </b>
                      </span>
                      {row.prize ? <span className="tabular-nums">{row.prize}</span> : null}
                    </p>
                    {row.needsReview ? (
                      <p className="mt-1 text-xs text-warn">待复核：{row.needsReview}</p>
                    ) : null}
                  </div>
                  <CompetitionVisibleSwitch id={row.id} name={row.name} hidden={row.hidden} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </PageShell>
  );
}

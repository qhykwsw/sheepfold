import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import {
  getEventStats,
  getPipelineBacklog,
  getPipelineStats,
  listPipelineDaily,
} from '@sheepfold/db';
import { dayRange, isGatewayFailureMessage, ITEM_STAGE_LABELS } from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PipelineChart } from '@/components/charts';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Empty, Panel, PanelHead } from '@/components/console/panel';
import { Pill } from '@/components/console/pill';
import { StatTile } from '@/components/console/stat-tile';
import { RelativeTime } from '@/components/status';
import { dayOf, int, md, minutes, stamp } from '@/lib/format';
import { resolveClock } from '@/lib/now';
import { emptyPipelineDay, fillDays, lastDays } from '@/lib/overview';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '处理流程' };
export const dynamic = 'force-dynamic';

const PURPOSE_LABELS: Record<string, string> = {
  analyze: '分析',
  translate: '翻译',
  embed: '向量化',
  cluster: '事件判定',
  brief: '每日简报',
  topic: '话题归类',
  game: '游戏判定',
  earnings: '财报',
  oss: '开源项目分类',
};

const isGatewayError = (error: string | null) => (error ? isGatewayFailureMessage(error) : false);

export default async function PipelinePage() {
  const db = getDb();
  const clock = await resolveClock(db);
  const { now } = clock;
  const today = dayOf(now);
  const fortnight = lastDays(today, 14);
  const [stats, eventStats, backlog, daily] = await Promise.all([
    getPipelineStats(db),
    getEventStats(db, now),
    getPipelineBacklog(db, now),
    listPipelineDaily(db, dayRange(fortnight[0]!).from),
  ]);
  const days = fillDays(fortnight, daily, emptyPipelineDay);
  const oldest = backlog.oldestAt
    ? Math.round((now.getTime() - backlog.oldestAt.getTime()) / 60_000)
    : null;
  const doneTotal = days.reduce((sum, d) => sum + d.done, 0);
  const tile = 'col-span-6 md:col-span-4 xl:col-span-2';
  const gatewayFailures = stats.failures.filter((row) => isGatewayError(row.stageError)).length;

  return (
    <PageShell
      title="处理流程"
      desc="条目依次经过取正文、分析与翻译、向量化，再归入事件；发布超过 7 天的历史存档直接跳过。某个阶段失败后留在原阶段，约 15 分钟后重试，条目自身的问题满 3 次标为失败"
    >
      <CardGrid>
        <StatTile className={tile} label="待取正文" value={int(backlog.extract)} />
        <StatTile className={tile} label="待分析与翻译" value={int(backlog.enrich)} />
        <StatTile className={tile} label="待向量化" value={int(backlog.embed)} />
        <StatTile className={tile} label="待归入事件" value={int(eventStats.unclustered)} />
        <StatTile
          className={tile}
          label="排队最久的"
          value={oldest === null ? '—' : minutes(oldest)}
          tone={
            oldest !== null && oldest > 180
              ? 'bad'
              : oldest !== null && oldest > 60
                ? 'warn'
                : undefined
          }
          foot={oldest === null ? '没有排队的条目' : '从发现到现在'}
        />
        <StatTile
          className={tile}
          label="标为失败"
          value={int(backlog.failedTotal)}
          tone={backlog.failedLastDay > 0 ? 'bad' : undefined}
          foot={`近 24 小时 ${int(backlog.failedLastDay)} 个`}
        />

        <Panel className="col-span-12 xl:col-span-8">
          <PanelHead
            title="每天处理完的条目"
            sub={
              <>
                近 14 天共{' '}
                <b className="font-semibold text-foreground tabular-nums">{int(doneTotal)}</b>{' '}
                条，标为失败的叠在上面；悬停看中位耗时和 LLM 调用
              </>
            }
          />
          <PipelineChart
            days={days}
            today={today}
            className="mt-3 h-64 max-md:h-52 xl:h-auto xl:min-h-64 xl:flex-1"
          />
        </Panel>

        <Panel className="col-span-12 xl:col-span-4">
          <PanelHead
            title="事件与简报"
            sub="白天每 2 小时出一版当天的简报，每天 7:30 出前一天的终版"
          />
          <dl className="mt-4 grid grid-cols-2 gap-2">
            {[
              { label: '事件总数', value: eventStats.events },
              { label: '近 24 小时新事件', value: eventStats.newEvents },
              { label: '当前热点', value: eventStats.hot },
              { label: '在用话题', value: eventStats.topics },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-[10px] border-2 border-foreground bg-lcd px-3 py-2.5"
              >
                <dt className="text-xs font-bold">{item.label}</dt>
                <dd className="pixel mt-1 text-xl font-bold tabular-nums">{int(item.value)}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-4 mb-1 text-xs font-medium text-muted-foreground">最近 7 期简报</h3>
          {eventStats.briefs.length === 0 ? (
            <Empty className="py-4">还没有生成过简报</Empty>
          ) : (
            <ul className="[&>li+li]:rule-dots text-[13px]">
              {eventStats.briefs.map((brief) => (
                <li key={brief.day} className="flex items-center gap-3 py-1.5">
                  <span className="w-12 font-mono tabular-nums">{md(brief.day)}</span>
                  <span className="text-muted-foreground">
                    <b className="font-mono font-medium text-foreground tabular-nums">
                      {brief.size}
                    </b>{' '}
                    个事件
                  </span>
                  <span className="ml-auto text-xs text-subtle-foreground">
                    <span className="font-mono tabular-nums">
                      {stamp(brief.generatedAt, today)}
                    </span>{' '}
                    生成
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel flush id="llm" className="col-span-12 overflow-hidden">
          <PanelHead
            className="px-5 pt-[18px] pb-3 max-md:px-4"
            title="LLM 用量"
            sub="近 24 小时，按用途和模型分"
          />
          {stats.usage.length === 0 ? (
            <Empty>近 24 小时没有调用</Empty>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
                    <TableHead className="pl-5">用途</TableHead>
                    <TableHead>模型</TableHead>
                    <TableHead className="text-right">调用</TableHead>
                    <TableHead className="text-right">失败</TableHead>
                    <TableHead className="text-right max-md:hidden">输入 token</TableHead>
                    <TableHead className="text-right max-md:hidden">输出 token</TableHead>
                    <TableHead className="pr-5 text-right">平均耗时</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.usage.map((row) => (
                    <TableRow key={`${row.purpose}-${row.model}`} className="[&>td]:py-2">
                      <TableCell className="pl-5">
                        {PURPOSE_LABELS[row.purpose] ?? row.purpose}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {row.model}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {int(row.calls)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono tabular-nums ${row.failed > 0 ? 'text-destructive' : 'text-subtle-foreground'}`}
                      >
                        {int(row.failed)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums max-md:hidden">
                        {int(row.promptTokens)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums max-md:hidden">
                        {int(row.completionTokens)}
                      </TableCell>
                      <TableCell className="pr-5 text-right tabular-nums">
                        {(row.avgMs / 1000).toFixed(1)} 秒
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>

        <Panel flush id="failed" className="col-span-12 overflow-hidden">
          <PanelHead
            className="px-5 pt-[18px] pb-3 max-md:px-4"
            title="标为失败的条目"
            sub={
              <>
                最近 20 个。LLM 网关故障造成的（标了「网关故障」），确认网关恢复后在运行机上执行{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                  bin/sheepfold items requeue-failed
                </code>{' '}
                看会放回哪些，再加{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                  --apply --note &lt;理由&gt;
                </code>{' '}
                放回失败的阶段重新处理
              </>
            }
            right={
              gatewayFailures > 0 ? <Pill tone="bad">{gatewayFailures} 个网关故障</Pill> : null
            }
          />
          {stats.failures.length === 0 ? (
            <Empty>没有标为失败的条目</Empty>
          ) : (
            <ul className="[&>li]:rule-dots">
              {stats.failures.map((row) => (
                <li
                  key={row.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-5 py-2.5 text-[13px] max-md:px-3"
                >
                  <a
                    href={row.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 truncate font-medium hover:underline"
                    title={row.title}
                  >
                    {row.title}
                  </a>
                  <span className="font-mono text-xs text-subtle-foreground tabular-nums">
                    <RelativeTime date={row.discoveredAt} />
                  </span>
                  <p className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Link href={`/sources?source=${row.sourceSlug}`} className="hover:underline">
                      {row.sourceName}
                    </Link>
                    <Pill>
                      {row.failedStage ? `${ITEM_STAGE_LABELS[row.failedStage]}失败` : '失败'}
                    </Pill>
                    {isGatewayError(row.stageError) ? <Pill tone="bad">网关故障</Pill> : null}
                    <span
                      className="min-w-0 basis-full text-destructive [overflow-wrap:anywhere] md:basis-auto md:flex-1 md:truncate"
                      title={row.stageError ?? undefined}
                    >
                      {row.stageError}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </CardGrid>
    </PageShell>
  );
}

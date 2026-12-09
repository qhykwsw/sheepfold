import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import type { FetchRunListRow } from '@sheepfold/db';
import { RUN_TRIGGER_LABELS } from '@sheepfold/domain';
import Link from 'next/link';
import { duration, stamp } from '@/lib/format';
import { Empty } from './console/panel';
import { RunStatusPill } from './status';

const sourceHref = (slug: string) => `/sources?source=${encodeURIComponent(slug)}`;

export function RunsTable({ rows, today }: { rows: FetchRunListRow[]; today: string }) {
  if (rows.length === 0) return <Empty>没有符合条件的抓取记录</Empty>;
  return (
    <>
      <Table className="max-md:hidden">
        <TableHeader>
          <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
            <TableHead className="pl-5">开始</TableHead>
            <TableHead>信源</TableHead>
            <TableHead>触发</TableHead>
            <TableHead>结果</TableHead>
            <TableHead className="text-right">耗时</TableHead>
            <TableHead className="text-right">抓到 / 新增</TableHead>
            <TableHead className="pr-5">错误</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((run) => (
            <TableRow key={run.id} className="[&>td]:py-2">
              <TableCell className="pl-5 font-mono text-xs text-muted-foreground tabular-nums">
                {stamp(run.startedAt, today)}
              </TableCell>
              <TableCell className="max-w-56">
                <Link href={sourceHref(run.sourceSlug)} className="block truncate hover:underline">
                  {run.sourceName}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {RUN_TRIGGER_LABELS[run.trigger]}
              </TableCell>
              <TableCell>
                <RunStatusPill status={run.status} errorKind={run.errorKind} />
              </TableCell>
              <TableCell className="text-right tabular-nums">{duration(run.durationMs)}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {run.itemsFetched === null ? '—' : `${run.itemsFetched} / ${run.itemsNew}`}
              </TableCell>
              <TableCell
                className="max-w-96 truncate pr-5 text-muted-foreground"
                title={run.errorMessage ?? undefined}
              >
                {run.errorMessage ?? ''}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ul className="[&>li+li]:rule-dots md:hidden">
        {rows.map((run) => (
          <li key={run.id} className="px-3 py-2.5">
            <p className="flex items-center gap-2">
              <Link
                href={sourceHref(run.sourceSlug)}
                className="min-w-0 flex-1 truncate font-medium"
              >
                {run.sourceName}
              </Link>
              <RunStatusPill status={run.status} errorKind={run.errorKind} />
            </p>
            <p className="mt-0.5 flex gap-3 text-xs text-muted-foreground tabular-nums">
              <span>{stamp(run.startedAt, today)}</span>
              <span>{duration(run.durationMs)}</span>
              <span>
                {run.itemsFetched === null ? '—' : `${run.itemsFetched} / ${run.itemsNew} 条`}
              </span>
              <span className="ml-auto">{RUN_TRIGGER_LABELS[run.trigger]}</span>
            </p>
            {run.errorMessage ? (
              <p className="mt-1 line-clamp-2 text-xs text-destructive [overflow-wrap:anywhere]">
                {run.errorMessage}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

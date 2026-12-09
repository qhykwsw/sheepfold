'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import type { LlmBenchmarks } from '@sheepfold/db';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { RankChange } from '@/components/rank-change';

type Row = LlmBenchmarks['rows'][number];
type Metric =
  | 'intelligenceIndex'
  | 'codingIndex'
  | 'mathIndex'
  | 'priceBlended'
  | 'outputSpeed'
  | 'timeToFirstToken';

function numberCell(digits: number): ColumnDef<Row>['cell'] {
  return function NumberCell({ getValue }) {
    const value = getValue<number | undefined>();
    return value === undefined ? (
      <span className="text-muted-foreground">—</span>
    ) : (
      value.toFixed(digits)
    );
  };
}

function sortable(label: string): ColumnDef<Row>['header'] {
  return function Header({ column }) {
    const sorted = column.getIsSorted();
    const Icon = sorted === 'desc' ? ArrowDown : sorted === 'asc' ? ArrowUp : ArrowUpDown;
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
        onClick={() => column.toggleSorting(sorted !== 'desc')}
      >
        {label}
        <Icon className={sorted ? 'size-3 text-foreground' : 'size-3 opacity-50'} />
      </button>
    );
  };
}

const metric = (key: Metric, label: string, digits: number): ColumnDef<Row> => ({
  id: key,
  accessorFn: (row) => row[key] ?? undefined,
  header: sortable(label),
  cell: numberCell(digits),
  sortUndefined: 'last',
});

const METRICS: Record<Metric, true> = {
  intelligenceIndex: true,
  codingIndex: true,
  mathIndex: true,
  priceBlended: true,
  outputSpeed: true,
  timeToFirstToken: true,
};
const isMetric = (id: string): id is Metric => id in METRICS;

export function LlmBenchmarksTable({ rows }: { rows: Row[] }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const columns = useMemo<ColumnDef<Row>[]>(() => {
    // 从最低分再往下留一点作零点，免得最后一名没有条
    const scores = rows.flatMap((row) => row.intelligenceIndex ?? []);
    const top = Math.max(...scores);
    const floor = Math.min(...scores) - (top - Math.min(...scores)) * 0.12 - 1;
    const all: ColumnDef<Row>[] = [
      { id: 'rank', header: '排名', cell: ({ row }) => row.original.rank ?? '—' },
      {
        id: 'change',
        header: '变化',
        cell: ({ row }) => (
          <RankChange rank={row.original.rank} previousRank={row.original.previousRank} />
        ),
      },
      { accessorKey: 'name', header: '模型' },
      { id: 'creator', header: '机构', cell: ({ row }) => row.original.creator ?? '—' },
      {
        ...metric('intelligenceIndex', '智能指数', 1),
        cell: ({ row }) => {
          const value = row.original.intelligenceIndex;
          if (value === null) return <span className="text-muted-foreground">—</span>;
          return (
            <>
              <span className="mr-3 hidden h-[5px] w-28 overflow-hidden rounded-full bg-border align-middle md:inline-block">
                <span
                  className="block h-full rounded-full bg-foreground/70"
                  style={{ width: `${Math.round(((value - floor) / (top - floor)) * 100)}%` }}
                />
              </span>
              {value.toFixed(1)}
            </>
          );
        },
      },
      metric('codingIndex', '编程', 1),
      metric('mathIndex', '数学', 1),
      metric('priceBlended', '价格 $/百万 token', 2),
      metric('outputSpeed', '速度 token/秒', 0),
      metric('timeToFirstToken', '延迟 秒', 2),
    ];
    return all.filter(
      (column) =>
        !column.id || !isMetric(column.id) || rows.some((row) => row[column.id as Metric] != null),
    );
  }, [rows]);
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const cellClass = (id: string) =>
    id === 'rank'
      ? 'w-12 text-right font-medium tabular-nums'
      : id === 'change'
        ? 'w-12 text-xs tabular-nums'
        : id === 'name'
          ? 'font-medium whitespace-normal'
          : id === 'creator'
            ? 'text-muted-foreground'
            : 'text-right tabular-nums';
  return (
    <div className="frame overflow-hidden [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
      <Table>
        <TableHeader className="bg-brand [&_th]:font-bold [&_th]:text-foreground [&_tr]:border-b-[2.5px] [&_tr]:border-foreground">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className={
                    header.column.id === 'rank'
                      ? 'w-12 text-right'
                      : header.column.id === 'change'
                        ? 'w-12'
                        : isMetric(header.column.id)
                          ? 'text-right'
                          : undefined
                  }
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id} className={cellClass(cell.column.id)}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

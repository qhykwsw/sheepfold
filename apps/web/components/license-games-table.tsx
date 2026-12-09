'use client';

import { Input } from '@sheepfold/ui/components/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { useMemo, useState } from 'react';

export type LicenseGame = Record<string, string>;

const LABELS: Record<string, string> = {
  name: '名称',
  category: '申报类别',
  publisher: '出版单位',
  operator: '运营单位',
  change: '变更信息',
  approvalNo: '批复文号',
  isbn: '出版物号',
  approvedAt: '批准时间',
};

export function LicenseGamesTable({ games }: { games: LicenseGame[] }) {
  const [filter, setFilter] = useState('');
  const columns = useMemo<ColumnDef<LicenseGame>[]>(() => {
    const keys = Object.keys(LABELS).filter((key) => games.some((game) => game[key]));
    return keys.map((key) => ({
      accessorKey: key,
      header: LABELS[key],
      cell: ({ getValue }) => getValue<string | undefined>() ?? '—',
    }));
  }, [games]);
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: games,
    columns,
    state: { globalFilter: filter },
    onGlobalFilterChange: setFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="flex flex-col gap-3">
      <Input
        placeholder="搜索游戏名、出版或运营单位"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        className="max-w-sm"
      />
      <div className="frame overflow-hidden [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
        <Table>
          <TableHeader className="bg-brand [&_th]:font-bold [&_th]:text-foreground [&_tr]:border-b-[2.5px] [&_tr]:border-foreground">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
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
                  <TableCell key={cell.id} className="whitespace-normal">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        共 {games.length} 款，当前显示 {table.getRowModel().rows.length} 款
      </p>
    </div>
  );
}

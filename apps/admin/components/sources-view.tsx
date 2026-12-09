'use client';

import { Button } from '@sheepfold/ui/components/button';
import { Input } from '@sheepfold/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sheepfold/ui/components/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import { cn } from '@sheepfold/ui/lib/utils';
import type { SourceHealthRow } from '@sheepfold/db';
import { SOURCE_TYPE_LABELS, SOURCE_TYPES, type SourceHealth } from '@sheepfold/domain';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { Empty } from './console/panel';
import { EnabledSwitch, RefetchButton } from './source-actions';
import { DomainTags, HEALTH_LABELS, HealthPill, RelativeTime, TierBadge } from './status';

const HEALTH_ORDER: SourceHealth[] = ['broken', 'failing', 'pending', 'healthy'];
const ALL = '__all__';

function useFilters() {
  const params = useSearchParams();
  const pathname = usePathname();
  const read = (key: string) => params.get(key) ?? '';
  const write = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
  };
  const hrefFor = useCallback(
    (slug: string) => {
      const next = new URLSearchParams(params);
      next.set('source', slug);
      return `${pathname}?${next.toString()}`;
    },
    [params, pathname],
  );
  return {
    q: read('q'),
    health: read('health'),
    type: read('type'),
    selected: params.get('source'),
    write,
    hrefFor,
  };
}

function SortHeader({
  label,
  sorted,
  onClick,
  align = 'left',
}: {
  label: string;
  sorted: false | 'asc' | 'desc';
  onClick: () => void;
  align?: 'left' | 'right';
}) {
  const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        align === 'right' && 'flex-row-reverse',
        sorted && 'text-foreground',
      )}
    >
      {label}
      <Icon className={cn('size-3.5', !sorted && 'opacity-40')} />
    </button>
  );
}

// 信源之间差两三个数量级，开方后再画，少的才看得见
function ItemsBar({ value, most }: { value: number; most: number }) {
  return (
    <span className="flex items-center justify-end gap-2.5">
      <span className="h-[5px] w-14 overflow-hidden rounded-full bg-border max-lg:hidden">
        <span
          className="block h-full rounded-full bg-foreground/60"
          style={{ width: `${Math.sqrt(value / Math.max(1, most)) * 100}%` }}
        />
      </span>
      <span className="w-12 text-right font-mono tabular-nums">
        {value.toLocaleString('zh-CN')}
      </span>
    </span>
  );
}

export function SourcesView({
  rows,
  domainNames,
}: {
  rows: SourceHealthRow[];
  domainNames: Record<string, string>;
}) {
  const filters = useFilters();
  const { hrefFor } = filters;
  const [query, setQuery] = useState(filters.q);
  const [sorting, setSorting] = useState<SortingState>([]);
  const most = useMemo(() => Math.max(1, ...rows.map((row) => row.itemsLast7Days)), [rows]);

  const columns = useMemo<ColumnDef<SourceHealthRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: ({ column }) => (
          <SortHeader
            label="信源"
            sorted={column.getIsSorted()}
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          />
        ),
        cell: ({ row }) => (
          <Link
            href={hrefFor(row.original.slug)}
            scroll={false}
            className="block max-w-64 min-w-0 rounded-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="block truncate font-medium group-hover/row:underline">
              {row.original.name}
            </span>
            <span className="block truncate font-mono text-[11px] text-subtle-foreground">
              {row.original.slug}
            </span>
          </Link>
        ),
      },
      {
        accessorKey: 'type',
        header: '类型',
        filterFn: 'equals',
        cell: ({ row }) => (
          <span className="text-muted-foreground">{SOURCE_TYPE_LABELS[row.original.type]}</span>
        ),
      },
      {
        accessorKey: 'domains',
        header: '领域',
        enableSorting: false,
        cell: ({ row }) => <DomainTags domains={row.original.domains} names={domainNames} />,
      },
      {
        accessorKey: 'tier',
        header: ({ column }) => (
          <SortHeader
            label="级别"
            sorted={column.getIsSorted()}
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          />
        ),
        cell: ({ row }) => <TierBadge tier={row.original.tier} />,
      },
      {
        accessorKey: 'health',
        header: '状态',
        filterFn: 'equals',
        cell: ({ row }) => <HealthPill health={row.original.health} />,
      },
      {
        accessorKey: 'lastSucceededAt',
        header: ({ column }) => (
          <SortHeader
            label="最近成功"
            sorted={column.getIsSorted()}
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          />
        ),
        sortingFn: 'datetime',
        sortUndefined: 'last',
        cell: ({ row }) => (
          <RelativeTime date={row.original.lastSucceededAt} className="text-muted-foreground" />
        ),
      },
      {
        accessorKey: 'consecutiveFailures',
        header: ({ column }) => (
          <SortHeader
            label="连续失败"
            align="right"
            sorted={column.getIsSorted()}
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          />
        ),
        cell: ({ row }) => (
          <span
            className={cn(
              'block text-right font-mono tabular-nums',
              row.original.consecutiveFailures > 0
                ? 'font-semibold text-warn'
                : 'text-subtle-foreground',
            )}
          >
            {row.original.consecutiveFailures}
          </span>
        ),
      },
      {
        accessorKey: 'itemsLast7Days',
        header: ({ column }) => (
          <SortHeader
            label="近 7 天条目"
            align="right"
            sorted={column.getIsSorted()}
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          />
        ),
        cell: ({ row }) => <ItemsBar value={row.original.itemsLast7Days} most={most} />,
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">启用和重抓</span>,
        cell: ({ row }) => (
          <span className="flex items-center justify-end gap-1">
            <EnabledSwitch sourceId={row.original.id} enabled={row.original.enabled} />
            <RefetchButton sourceId={row.original.id} name={row.original.name} />
          </span>
        ),
      },
    ],
    [domainNames, most, hrefFor],
  );

  const columnFilters = useMemo(
    () =>
      [
        filters.health ? { id: 'health', value: filters.health } : null,
        filters.type ? { id: 'type', value: filters.type } : null,
      ].filter((filter) => filter !== null),
    [filters.health, filters.type],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, columnFilters, globalFilter: filters.q },
    onSortingChange: setSorting,
    globalFilterFn: (row, _columnId, value: string) => {
      const query = value.toLowerCase();
      return (
        row.original.name.toLowerCase().includes(query) ||
        row.original.slug.toLowerCase().includes(query)
      );
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const visible = table.getRowModel().rows;
  const filtered = Boolean(filters.q || filters.health || filters.type);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b-2 border-foreground px-4 py-3 max-md:px-3">
        <div className="relative w-64 max-md:w-full">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
          <Input
            placeholder="搜索信源名称或 slug"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              filters.write('q', event.target.value.trim());
            }}
            className="bg-card pl-8"
            aria-label="搜索信源"
          />
        </div>
        <Select
          value={filters.health || ALL}
          onValueChange={(value) => filters.write('health', value === ALL ? '' : value)}
        >
          <SelectTrigger className="w-32 bg-card max-md:flex-1" aria-label="按状态筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部状态</SelectItem>
            {HEALTH_ORDER.map((health) => (
              <SelectItem key={health} value={health}>
                {HEALTH_LABELS[health]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.type || ALL}
          onValueChange={(value) => filters.write('type', value === ALL ? '' : value)}
        >
          <SelectTrigger className="w-32 bg-card max-md:flex-1" aria-label="按类型筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部类型</SelectItem>
            {SOURCE_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {SOURCE_TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery('');
              const next = new URLSearchParams(window.location.search);
              for (const key of ['q', 'health', 'type']) next.delete(key);
              const query = next.toString();
              window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
            }}
          >
            <X />
            清除筛选
          </Button>
        ) : null}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {visible.length} / {rows.length} 个信源
        </span>
      </div>

      {visible.length === 0 ? (
        <Empty>没有符合筛选条件的信源</Empty>
      ) : (
        <>
          <Table className="max-md:hidden">
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id} className="hover:bg-transparent">
                  {group.headers.map((header) => (
                    <TableHead
                      key={header.id}
                      className="h-9 text-xs font-medium text-muted-foreground first:pl-5 last:pr-5"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.original.slug === filters.selected ? 'selected' : undefined}
                  className={cn(
                    'group/row data-[state=selected]:bg-wash',
                    !row.original.enabled && 'text-muted-foreground [&_td]:opacity-60',
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="py-2 first:pl-5 last:pr-5">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <ul className="[&>li+li]:rule-dots md:hidden">
            {visible.map(({ original: row }) => (
              <li
                key={row.id}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5',
                  row.slug === filters.selected && 'bg-wash',
                  !row.enabled && 'opacity-60',
                )}
              >
                <Link href={filters.hrefFor(row.slug)} scroll={false} className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{row.name}</span>
                    <TierBadge tier={row.tier} />
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <HealthPill health={row.health} />
                    <span>{SOURCE_TYPE_LABELS[row.type]}</span>
                    <span>
                      近 7 天{' '}
                      <b className="font-mono font-medium text-foreground">{row.itemsLast7Days}</b>{' '}
                      条
                    </span>
                  </span>
                </Link>
                <EnabledSwitch sourceId={row.id} enabled={row.enabled} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

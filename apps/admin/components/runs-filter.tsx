'use client';

import { Button } from '@sheepfold/ui/components/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@sheepfold/ui/components/command';
import { Popover, PopoverContent, PopoverTrigger } from '@sheepfold/ui/components/popover';
import { ChevronsUpDown, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Segmented } from './console/segmented';

const STATUSES = [
  { value: 'all', label: '全部' },
  { value: 'failed', label: '失败' },
  { value: 'succeeded', label: '成功' },
  { value: 'running', label: '进行中' },
] as const;

type StatusFilter = (typeof STATUSES)[number]['value'];

export function RunsFilter({ sources }: { sources: { slug: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const source = params.get('source');
  const current = sources.find((s) => s.slug === source);
  const status = (params.get('status') ?? 'all') as StatusFilter;

  const go = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    const query = next.toString();
    startTransition(() =>
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }),
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            role="combobox"
            aria-expanded={open}
            aria-label={`按信源筛选：${current?.name ?? '全部信源'}`}
            className="w-56 justify-between bg-card font-normal max-md:w-full max-md:flex-1"
          >
            <span className="truncate">{current?.name ?? '全部信源'}</span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-0">
          <Command>
            <CommandInput placeholder="搜索信源" />
            <CommandList>
              <CommandEmpty>没有这个信源</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value="全部信源"
                  data-checked={!source}
                  onSelect={() => {
                    setOpen(false);
                    go('source', null);
                  }}
                >
                  全部信源
                </CommandItem>
                {sources.map((s) => (
                  <CommandItem
                    key={s.slug}
                    value={`${s.name} ${s.slug}`}
                    data-checked={s.slug === source}
                    onSelect={() => {
                      setOpen(false);
                      go('source', s.slug);
                    }}
                  >
                    <span className="truncate">{s.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {current ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="不按信源筛选"
          onClick={() => go('source', null)}
        >
          <X />
        </Button>
      ) : null}
      <Segmented
        options={STATUSES}
        value={status}
        onChange={(value) => go('status', value === 'all' ? null : value)}
        label="按结果筛选"
        className="max-md:w-full"
      />
    </div>
  );
}

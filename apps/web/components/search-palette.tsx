'use client';

import { eventPath, itemPath } from '@sheepfold/domain';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@sheepfold/ui/components/command';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { quickSearch } from '@/app/actions';

const SECTIONS = [
  { href: '/', label: '简报' },
  { href: '/feed', label: '快讯' },
  { href: '/hot', label: '热点' },
  { href: '/trends', label: '趋势' },
  { href: '/columns', label: '专栏' },
] as const;

type Results = Awaited<ReturnType<typeof quickSearch>> & { query: string };

export function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const q = query.trim();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!q) return;
    let stale = false;
    const timer = setTimeout(() => {
      void quickSearch(q).then((found) => {
        if (!stale) setResults({ ...found, query: q });
      });
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };
  const fresh = results && results.query === q ? results : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press ml-auto flex items-center gap-2 rounded-full border-[2.5px] border-foreground bg-card py-1.5 pr-1.5 pl-3 text-sm text-muted-foreground shadow-hard-sm md:ml-0"
      >
        <Search className="size-4 text-foreground" strokeWidth={2.75} />
        <span className="hidden sm:inline">搜索事件和条目</span>
        <span className="sr-only sm:hidden">搜索</span>
        <kbd className="pixel hidden size-6 place-items-center rounded-full bg-foreground text-xs text-background sm:grid">
          /
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="搜索"
        description="搜索事件和条目，或者跳到某个板块"
        className="sm:max-w-xl"
      >
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="搜索事件和条目" />
          <CommandList>
            {q ? (
              <>
                <CommandGroup>
                  <CommandItem
                    value="all"
                    onSelect={() => go(`/search?q=${encodeURIComponent(q)}`)}
                  >
                    <Search />
                    查看「{q}」的全部结果
                  </CommandItem>
                </CommandGroup>
                {fresh && fresh.events.length > 0 ? (
                  <CommandGroup heading="事件">
                    {fresh.events.map((event) => (
                      <CommandItem
                        key={event.id}
                        value={`event-${event.id}`}
                        onSelect={() => go(eventPath(event.id))}
                      >
                        <span className="line-clamp-1">{event.title}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}
                {fresh && fresh.items.length > 0 ? (
                  <CommandGroup heading="条目">
                    {fresh.items.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={`item-${item.id}`}
                        onSelect={() => go(itemPath(item.id))}
                      >
                        <span className="line-clamp-1 flex-1">{item.title}</span>
                        <span className="shrink-0 text-xs text-subtle-foreground">
                          {item.source}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}
                {fresh && fresh.events.length === 0 && fresh.items.length === 0 ? (
                  <CommandEmpty>没有找到与「{q}」相关的内容。</CommandEmpty>
                ) : null}
              </>
            ) : (
              <CommandGroup heading="板块">
                {SECTIONS.map((section) => (
                  <CommandItem
                    key={section.href}
                    value={section.href}
                    onSelect={() => go(section.href)}
                  >
                    {section.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}

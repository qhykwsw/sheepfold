'use client';

import { Button } from '@sheepfold/ui/components/button';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useRef } from 'react';
import { FeedItemRow } from '@/components/feed-item';
import { LastReadDivider } from '@/components/last-read';
import { SectionHeading } from '@/components/section-heading';
import type { FeedEntry, FeedPage } from '@/lib/feed';
import { dayLabel } from '@/lib/time';

const LOAD_AHEAD = '0px 0px 800px 0px';

function groupByDay(items: FeedEntry[]) {
  const groups: { day: string; items: { item: FeedEntry; newer: FeedEntry | undefined }[] }[] = [];
  items.forEach((item, index) => {
    const row = { item, newer: items[index - 1] };
    const last = groups.at(-1);
    if (last?.day === item.day) last.items.push(row);
    else groups.push({ day: item.day, items: [row] });
  });
  return groups;
}

export function FeedList({
  initial,
  domain,
  all,
  olderHref,
}: {
  initial: FeedPage;
  domain: string | undefined;
  all: boolean;
  olderHref: string | null;
}) {
  const { data, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } =
    useInfiniteQuery({
      // 第一条的 id 也放进键里：回到这页时接着用已加载的内容，来了新条目就从头开始
      queryKey: ['feed', domain ?? '', all, initial.items[0]?.id ?? 0],
      queryFn: async ({ pageParam }): Promise<FeedPage> => {
        const params = new URLSearchParams();
        if (domain) params.set('domain', domain);
        if (all) params.set('all', '1');
        if (pageParam) params.set('before', pageParam);
        const response = await fetch(`/feed/more?${params.toString()}`);
        if (!response.ok) throw new Error(`取快讯失败：HTTP ${response.status}`);
        return (await response.json()) as FeedPage;
      },
      initialPageParam: null as string | null,
      initialData: { pages: [initial], pageParams: [null] },
      getNextPageParam: (last) => last.next,
      staleTime: Infinity,
      gcTime: 30 * 60_000,
      retry: 1,
    });

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: LOAD_AHEAD },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const groups = groupByDay(data.pages.flatMap((page) => page.items));

  return (
    <>
      {groups.map((group, index) => (
        <section key={group.day}>
          <SectionHeading
            title={dayLabel(new Date(group.items[0]!.item.at))}
            aside={
              index < groups.length - 1 || !hasNextPage ? `${group.items.length} 个条目` : undefined
            }
            className="sticky top-[7.5rem] z-10 bg-background/95 py-2 backdrop-blur md:top-[4.75rem]"
          />
          <div className="frame mt-2 px-5 [&>*+*]:rule-dots">
            {group.items.map(({ item, newer }) => (
              <Fragment key={item.id}>
                {newer ? <LastReadDivider newer={newer.at} older={item.at} /> : null}
                <FeedItemRow item={item} />
              </Fragment>
            ))}
          </div>
        </section>
      ))}

      <div ref={sentinel} aria-hidden />
      {isFetchNextPageError ? (
        <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
          更早的快讯没有取到
          <Button variant="outline" size="sm" onClick={() => void fetchNextPage()}>
            重试
          </Button>
        </div>
      ) : hasNextPage ? (
        <p className="min-h-5 text-center text-sm text-muted-foreground" aria-live="polite">
          {isFetchingNextPage ? '正在加载更早的快讯…' : null}
        </p>
      ) : (
        <p className="text-center text-xs text-subtle-foreground">没有更早的了</p>
      )}
      {olderHref ? (
        <noscript>
          <a href={olderHref} className="block text-center text-sm underline">
            更早的快讯
          </a>
        </noscript>
      ) : null}
    </>
  );
}

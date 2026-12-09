import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FeedFilters } from '@/components/feed-filters';
import { FeedList } from '@/components/feed-list';
import { HotList } from '@/components/hot-list';
import { LastReadTracker } from '@/components/last-read';
import { PageHeader } from '@/components/page-header';
import { TopicMovers } from '@/components/topic-movers';
import { activeDomains } from '@/lib/domains';
import { loadFeedPage } from '@/lib/feed';

export const metadata: Metadata = { title: '快讯' };
export const dynamic = 'force-dynamic';

type SearchParams = { domain?: string; all?: string; before?: string };

export default async function FeedPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const domains = await activeDomains();
  const domain = domains.find((d) => d.slug === params.domain)?.slug;
  const all = params.all === '1';
  const page = await loadFeedPage({ domain, all, before: params.before });
  const olderHref = (() => {
    if (!page.next) return null;
    const next = new URLSearchParams();
    if (domain) next.set('domain', domain);
    if (all) next.set('all', '1');
    next.set('before', page.next);
    return `/feed?${next.toString()}`;
  })();

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="flex min-w-0 flex-col gap-8">
        <PageHeader
          title="快讯"
          description={
            <>
              {domains.map((d) => d.name).join('、') || '各'}
              领域的一手信息
            </>
          }
        >
          <Suspense>
            <FeedFilters domains={domains.map(({ slug, name }) => ({ slug, name }))} />
          </Suspense>
        </PageHeader>

        {!params.before && page.items[0] ? <LastReadTracker newest={page.items[0].at} /> : null}

        {page.items.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            还没有符合条件的快讯，新内容处理完成后会出现在这里。
          </p>
        ) : (
          <FeedList initial={page} domain={domain} all={all} olderHref={olderHref} />
        )}
      </div>
      <aside className="flex flex-col gap-8">
        <HotList />
        <TopicMovers />
      </aside>
    </div>
  );
}

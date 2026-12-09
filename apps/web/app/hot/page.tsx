import { listHotEvents } from '@sheepfold/db';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { EventRow } from '@/components/event-row';
import { FeedFilters } from '@/components/feed-filters';
import { LatestItems } from '@/components/latest-items';
import { PageHeader } from '@/components/page-header';
import { RankNumber } from '@/components/rank-number';
import { TopicMovers } from '@/components/topic-movers';
import { activeDomains } from '@/lib/domains';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '热点' };
export const dynamic = 'force-dynamic';

export default async function HotPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  const domains = await activeDomains();
  const requested = (await searchParams).domain;
  const domain = domains.find((d) => d.slug === requested)?.slug;
  const events = await listHotEvents(getDb(), new Date(), { domain, limit: 30 });

  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="热点" description="正在被多家信源讨论的事件">
          <Suspense>
            <FeedFilters
              domains={domains.map(({ slug, name }) => ({ slug, name }))}
              importantToggle={false}
            />
          </Suspense>
        </PageHeader>

        {events.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">暂时没有热点。</p>
        ) : (
          <ol className="frame px-4 md:px-6 [&>li+li]:rule-dots">
            {events.map((event, index) => (
              <li
                key={event.id}
                className="grid grid-cols-[2.75rem_minmax(0,1fr)] md:grid-cols-[3.5rem_minmax(0,1fr)]"
              >
                <RankNumber
                  rank={index + 1}
                  highlight={index < 3}
                  className="mt-5 h-9 min-w-9 text-xl"
                />
                <EventRow event={event} />
              </li>
            ))}
          </ol>
        )}
      </div>
      <aside className="flex flex-col gap-8">
        <TopicMovers />
        <LatestItems />
      </aside>
    </div>
  );
}

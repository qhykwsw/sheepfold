import { Button } from '@sheepfold/ui/components/button';
import { Input } from '@sheepfold/ui/components/input';
import { searchEvents, searchItems } from '@sheepfold/db';
import { Search } from 'lucide-react';
import type { Metadata } from 'next';
import { EventRow } from '@/components/event-row';
import { FeedItemRow } from '@/components/feed-item';
import { PageHeader } from '@/components/page-header';
import { SectionHeading } from '@/components/section-heading';
import { domainNames } from '@/lib/domains';
import { toFeedEntry } from '@/lib/feed';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '搜索' };
export const dynamic = 'force-dynamic';

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = ((await searchParams).q ?? '').trim().slice(0, 100);
  const db = getDb();
  const [events, items, names] = await Promise.all([
    q ? searchEvents(db, q, 10) : [],
    q ? searchItems(db, q, 30) : [],
    domainNames(),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-8">
      <PageHeader title="搜索" description="搜索事件和条目">
        <form action="/search" className="flex gap-2">
          <Input
            name="q"
            defaultValue={q}
            placeholder="搜索事件和条目"
            autoFocus
            className="h-10 text-base"
          />
          <Button type="submit" size="lg">
            <Search />
            搜索
          </Button>
        </form>
      </PageHeader>

      {q && events.length === 0 && items.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          没有找到与「{q}」相关的内容。
        </p>
      ) : null}

      {events.length > 0 ? (
        <section>
          <SectionHeading title="事件" aside={`${events.length} 个`} />
          <div className="frame mt-4 px-5 [&>*+*]:rule-dots">
            {events.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </div>
        </section>
      ) : null}

      {items.length > 0 ? (
        <section>
          <SectionHeading title="条目" aside={`${items.length} 个`} />
          <div className="frame mt-4 px-5 [&>*+*]:rule-dots">
            {items.map((item) => (
              <FeedItemRow key={item.id} item={toFeedEntry(item, names)} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

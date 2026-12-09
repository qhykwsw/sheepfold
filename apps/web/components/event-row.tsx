import type { EventCard } from '@sheepfold/db';
import { eventPath, IMPORTANT_THRESHOLD } from '@sheepfold/domain';
import Link from 'next/link';
import { EventSignals } from '@/components/event-signals';
import { ImportantBadge } from '@/components/important-badge';
import { domainNames } from '@/lib/domains';

export async function EventRow({ event }: { event: EventCard }) {
  const names = await domainNames();
  return (
    <article className="py-5">
      <div className="mb-1.5 flex items-center gap-2.5 text-xs text-subtle-foreground">
        {event.importance >= IMPORTANT_THRESHOLD ? <ImportantBadge /> : null}
        <span>{event.domains.map((domain) => names[domain] ?? domain).join(' / ')}</span>
      </div>
      <h3 className="text-[1.1875rem] leading-[1.45] font-bold">
        <Link href={eventPath(event.id)} className="hl">
          {event.titleZh}
        </Link>
      </h3>
      {event.summaryZh ? (
        <p className="mt-1.5 line-clamp-2 text-[0.90625rem] leading-[1.8] text-muted-foreground">
          {event.summaryZh}
        </p>
      ) : null}
      <EventSignals event={event} className="mt-3" />
    </article>
  );
}

import { eventPath } from '@sheepfold/domain';
import { listHotEvents } from '@sheepfold/db';
import Link from 'next/link';
import { BuzzBar } from '@/components/buzz-bar';
import { DOTTED_LIST, FrameCard } from '@/components/frame-card';
import { RankNumber } from '@/components/rank-number';
import { domainNames } from '@/lib/domains';
import { getDb } from '@/lib/server';

export async function HotList({ limit = 8 }: { limit?: number }) {
  const [events, names] = await Promise.all([
    listHotEvents(getDb(), new Date(), { limit }),
    domainNames(),
  ]);
  return (
    <FrameCard title="热点" titleHref="/hot" aside="全部" href="/hot">
      {events.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">暂时没有热点。</p>
      ) : (
        <ol className={DOTTED_LIST}>
          {events.map((event, index) => (
            <li key={event.id} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-1 py-3">
              <RankNumber rank={index + 1} highlight={index < 3} />
              <div className="min-w-0">
                <Link
                  href={eventPath(event.id)}
                  className="text-[0.9375rem] leading-normal font-bold hl"
                >
                  {event.titleZh}
                </Link>
                <div className="mt-1.5 flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                  <span className="inline-flex items-center gap-2">
                    <BuzzBar buzz={event.buzz} domains={event.domains} />
                    <b className="font-bold text-foreground">{event.buzz.toFixed(1)}</b>
                  </span>
                  <span className="shrink-0">{event.sourceCount} 个信源</span>
                  <span className="truncate">
                    {event.domains.map((domain) => names[domain] ?? domain).join(' / ')}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </FrameCard>
  );
}

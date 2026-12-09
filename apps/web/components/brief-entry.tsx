import type { DailyBrief, EventCard } from '@sheepfold/db';
import { eventPath, IMPORTANT_THRESHOLD } from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import { BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { BuzzBar } from '@/components/buzz-bar';
import { EventSignals } from '@/components/event-signals';
import { ImportantBadge } from '@/components/important-badge';
import { SheepComment } from '@/components/sheep-comment';
import { domainNames } from '@/lib/domains';
import { relative } from '@/lib/time';

type Entry = DailyBrief['entries'][number];

function Seq({ n, lead }: { n: number; lead: boolean }) {
  return (
    <span
      className={cn(
        'pixel grid place-items-center rounded-[9px] bg-foreground text-base font-bold text-brand',
        lead ? 'h-9 min-w-9 px-2' : 'h-7 min-w-7 px-1.5',
      )}
    >
      {String(n).padStart(2, '0')}
    </span>
  );
}

async function SignalScreen({ event }: { event: EventCard }) {
  const row = 'flex items-baseline justify-between gap-3';
  return (
    <div className="flex flex-col self-start rounded-[16px] border-[2.5px] border-foreground bg-lcd p-4 text-xs font-medium tabular-nums">
      <span className="font-bold">讨论度</span>
      <span className="pixel mt-1.5 text-[2.5rem] leading-none font-bold">
        {event.buzz.toFixed(1)}
      </span>
      <BuzzBar buzz={event.buzz} domains={event.domains} size="lg" className="mt-3" />
      <span className="dither-50 mt-4 mb-3 h-[2px]" />
      <span className={row}>
        <span>信源</span>
        <span>{event.sourceCount} 个</span>
      </span>
      <span className={cn(row, 'mt-1.5')}>
        <span>条目</span>
        <span>{event.itemCount} 个</span>
      </span>
      <span className={cn(row, 'mt-1.5')}>
        <span>首报</span>
        <span>{relative(event.firstReportedAt)}</span>
      </span>
      {event.officialAt ? (
        <span className="mt-3 inline-flex items-center gap-1 self-start rounded-[6px] bg-foreground px-2 py-1 font-bold text-background">
          <BadgeCheck className="size-3.5" strokeWidth={2.5} />
          已有官方发布
        </span>
      ) : null}
    </div>
  );
}

export async function BriefEntry({
  entry,
  index,
  lead = false,
}: {
  entry: Entry;
  index: number;
  lead?: boolean;
}) {
  const { event } = entry;
  const names = await domainNames();
  const also = event.domains.filter((domain) => domain !== entry.domain);
  const body = (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <Seq n={index + 1} lead={lead} />
        {event.importance >= IMPORTANT_THRESHOLD ? <ImportantBadge /> : null}
        {entry.domain && also.length > 0 ? (
          <span className="rounded-full border-2 border-foreground/15 px-2.5 py-px text-xs text-muted-foreground">
            兼属{also.map((domain) => names[domain] ?? domain).join('、')}
          </span>
        ) : null}
      </div>
      <h3
        className={cn(
          'font-black',
          lead
            ? 'mt-3.5 text-[1.625rem] leading-[1.34] text-balance md:text-[1.9375rem]'
            : 'mt-3 text-[1.1875rem] leading-[1.45]',
        )}
      >
        <Link href={eventPath(event.id)} className="hl">
          {event.titleZh}
        </Link>
      </h3>
      {event.summaryZh ? (
        <p
          className={cn(
            'leading-[1.85] text-muted-foreground',
            lead
              ? 'mt-3 line-clamp-4 max-w-[62ch] text-[0.96875rem]'
              : 'mt-2 line-clamp-3 text-[0.90625rem]',
          )}
        >
          {event.summaryZh}
        </p>
      ) : null}
      <div className="mt-5">
        <SheepComment text={entry.comment} lead={lead} />
      </div>
      {lead ? null : (
        <div className="mt-auto pt-4">
          <div className="dither-50 h-[2px] opacity-30" />
          <EventSignals event={event} className="mt-3" />
        </div>
      )}
    </div>
  );
  return lead ? (
    <article className="frame-lg grid gap-7 p-5 md:grid-cols-[minmax(0,1fr)_12.25rem] md:p-7 lg:grid-cols-1 xl:grid-cols-[minmax(0,1fr)_12.25rem]">
      {body}
      <SignalScreen event={event} />
    </article>
  ) : (
    <article className="frame flex flex-col p-5">{body}</article>
  );
}

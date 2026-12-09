import type { EventCard } from '@sheepfold/db';
import { cn } from '@sheepfold/ui/lib/utils';
import { BadgeCheck, Clock, Radio } from 'lucide-react';
import { BuzzBar } from '@/components/buzz-bar';
import { relative } from '@/lib/time';

export function EventSignals({ event, className }: { event: EventCard; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground tabular-nums',
        className,
      )}
    >
      <span className="inline-flex items-center gap-2">
        <BuzzBar buzz={event.buzz} domains={event.domains} />
        <b className="font-bold text-foreground">讨论度 {event.buzz.toFixed(1)}</b>
      </span>
      <span className="inline-flex items-center gap-1">
        <Radio className="size-3.5" strokeWidth={2.5} />
        {event.sourceCount} 个信源 / {event.itemCount} 个条目
      </span>
      <span className="inline-flex items-center gap-1">
        <Clock className="size-3.5" strokeWidth={2.5} />
        首报于 {relative(event.firstReportedAt)}
      </span>
      {event.officialAt ? (
        <span className="inline-flex items-center gap-1 font-bold text-foreground">
          <BadgeCheck className="size-3.5" strokeWidth={2.5} />
          已有官方发布
        </span>
      ) : null}
    </div>
  );
}

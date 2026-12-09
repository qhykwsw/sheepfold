import { itemPath } from '@sheepfold/domain';
import Link from 'next/link';
import { ImportantBadge } from '@/components/important-badge';
import { ItemTags } from '@/components/item-tags';
import type { FeedEntry } from '@/lib/feed';
import { clock } from '@/lib/time';

export function FeedItemRow({ item }: { item: FeedEntry }) {
  return (
    <article className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 py-4">
      <time dateTime={item.at} className="pt-px text-sm font-bold text-foreground tabular-nums">
        {clock(new Date(item.at))}
      </time>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-subtle-foreground">
          <span className="font-medium text-foreground/85">{item.sourceName}</span>
          <span>{item.sourceType}</span>
          {item.important ? <ImportantBadge /> : null}
          {item.domains ? <span>{item.domains}</span> : null}
          <ItemTags tags={item.tags} />
        </div>
        <h3 className="mt-1 text-[1.125rem] leading-normal font-semibold">
          <Link href={itemPath(item.id)} className="hl">
            {item.title}
          </Link>
        </h3>
        {item.original ? (
          <p className="mt-0.5 line-clamp-1 text-xs text-subtle-foreground">{item.original}</p>
        ) : null}
        {item.summary ? (
          <p className="mt-1.5 line-clamp-2 text-[0.90625rem] leading-[1.8] text-muted-foreground">
            {item.summary}
          </p>
        ) : null}
      </div>
    </article>
  );
}

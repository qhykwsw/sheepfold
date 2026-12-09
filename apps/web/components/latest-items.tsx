import { itemPath } from '@sheepfold/domain';
import { listFeedItems } from '@sheepfold/db';
import Link from 'next/link';
import { DOTTED_LIST, FrameCard } from '@/components/frame-card';
import { getDb } from '@/lib/server';
import { clock } from '@/lib/time';

export async function LatestItems({ limit = 8 }: { limit?: number }) {
  const items = await listFeedItems(getDb(), { importantOnly: true, limit });
  if (items.length === 0) return null;
  return (
    <FrameCard title="最新快讯" titleHref="/feed" aside="全部" href="/feed">
      <ul className={DOTTED_LIST}>
        {items.map((item) => (
          <li key={item.id} className="grid grid-cols-[2.875rem_minmax(0,1fr)] gap-1 py-2.5">
            <time
              dateTime={item.at.toISOString()}
              className="text-[0.8125rem] leading-[1.7] font-bold text-foreground tabular-nums"
            >
              {clock(item.at)}
            </time>
            <div>
              <Link
                href={itemPath(item.id)}
                className="block text-[0.875rem] leading-[1.55] font-semibold link-ul"
              >
                {item.titleZh ?? item.title}
              </Link>
              <p className="text-xs text-subtle-foreground">{item.sourceName}</p>
            </div>
          </li>
        ))}
      </ul>
    </FrameCard>
  );
}

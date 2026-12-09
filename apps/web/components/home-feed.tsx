import { itemPath } from '@sheepfold/domain';
import { listFeedItems } from '@sheepfold/db';
import Link from 'next/link';
import { SectionHeading } from '@/components/section-heading';
import { domainNames } from '@/lib/domains';
import { getDb } from '@/lib/server';
import { clock } from '@/lib/time';

export async function HomeFeed() {
  const [items, names] = await Promise.all([
    listFeedItems(getDb(), { importantOnly: true, limit: 10 }),
    domainNames(),
  ]);
  if (items.length === 0) return null;
  return (
    <section>
      <SectionHeading title="此刻 · 快讯" aside="进入快讯" href="/feed" />
      <ul className="frame mt-5 gap-x-10 px-5 py-2 sm:columns-2 lg:columns-1 xl:columns-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="grid break-inside-avoid grid-cols-[2.875rem_minmax(0,1fr)] gap-1 py-3 [&+li]:rule-dots"
          >
            <time
              dateTime={item.at.toISOString()}
              className="text-[0.8125rem] leading-[1.75] font-bold text-foreground tabular-nums"
            >
              {clock(item.at)}
            </time>
            <div>
              <Link
                href={itemPath(item.id)}
                className="block text-[0.90625rem] leading-[1.55] font-semibold link-ul"
              >
                {item.titleZh ?? item.title}
              </Link>
              <p className="text-xs text-subtle-foreground">
                {item.sourceName}
                {item.itemDomains?.length
                  ? ` · ${item.itemDomains.map((domain) => names[domain] ?? domain).join(' / ')}`
                  : ''}
                {item.language && !item.language.startsWith('zh') && item.titleZh ? ' · 译' : ''}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

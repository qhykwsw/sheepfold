import { getDailyBrief, type DailyBrief } from '@sheepfold/db';
import Link from 'next/link';
import { BriefConsole } from '@/components/brief-console';
import { BriefEntry } from '@/components/brief-entry';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';
import { HomeFeed } from '@/components/home-feed';
import { HomeRail } from '@/components/home-rail';
import { SectionHeading } from '@/components/section-heading';
import { domainNames } from '@/lib/domains';
import { getDb } from '@/lib/server';
import { briefDay, fullTime } from '@/lib/time';

export const dynamic = 'force-dynamic';

type SearchParams = { date?: string };

function sectionsOf(entries: DailyBrief['entries']) {
  const sections: { domain: string | null; entries: DailyBrief['entries'] }[] = [];
  for (const entry of entries) {
    const last = sections.at(-1);
    if (last && last.domain === entry.domain) last.entries.push(entry);
    else sections.push({ domain: entry.domain, entries: [entry] });
  }
  return sections;
}

export default async function BriefPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { date } = await searchParams;
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
  const [brief, names] = await Promise.all([getDailyBrief(getDb(), day), domainNames()]);

  if (!brief) {
    return (
      <div className="frame-lg mx-auto flex max-w-xl flex-col items-center gap-5 bg-brand px-6 py-14 text-center">
        <PixelSheep variant="full" className="w-[114px]" />
        <h1 className="text-[1.75rem] font-black">每日简报</h1>
        <p className="max-w-md text-sm">
          {day ? `${briefDay(day)}没有简报。` : '第一期简报还在准备中。'}
        </p>
        <div className="flex gap-3">
          <Link
            href="/feed"
            className="press rounded-full border-[2.5px] border-foreground bg-card px-4 py-1.5 text-sm font-bold shadow-hard-sm"
          >
            看快讯
          </Link>
          <Link
            href="/hot"
            className="press rounded-full border-[2.5px] border-foreground bg-card px-4 py-1.5 text-sm font-bold shadow-hard-sm"
          >
            看热点
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-x-12 gap-y-14 lg:grid-cols-[minmax(0,1fr)_22.25rem]">
      <div className="flex min-w-0 flex-col gap-14">
        <BriefConsole brief={brief} />

        {sectionsOf(brief.entries).map((section) => {
          const [lead, ...rest] = section.entries;
          if (!lead) return null;
          return (
            <section key={section.domain ?? 'all'}>
              {section.domain ? (
                <SectionHeading
                  size="lg"
                  title={names[section.domain] ?? section.domain}
                  aside={`${section.entries.length} 个事件`}
                  className="mb-6"
                />
              ) : null}
              <BriefEntry entry={lead} index={0} lead />
              {rest.length > 0 ? (
                <div className="mt-7 grid grid-cols-1 gap-6 md:grid-cols-2 md:[&>:last-child:nth-child(odd)]:col-span-2 lg:grid-cols-1 lg:[&>:last-child:nth-child(odd)]:col-span-1 xl:grid-cols-2 xl:[&>:last-child:nth-child(odd)]:col-span-2">
                  {rest.map((entry, index) => (
                    <BriefEntry key={entry.event.id} entry={entry} index={index + 1} />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}

        <p className="-mt-8 text-xs text-subtle-foreground">
          由模型撰写，生成于 {fullTime(brief.generatedAt)}
        </p>

        <HomeFeed />
      </div>
      <HomeRail />
    </div>
  );
}

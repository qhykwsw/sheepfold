import { getEventDetail, listEventTopics, type EventDetail } from '@sheepfold/db';
import { IMPORTANT_THRESHOLD, itemPath, SOURCE_TYPE_LABELS, topicPath } from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache, type ReactNode } from 'react';
import { EventSignals } from '@/components/event-signals';
import { Eyebrow } from '@/components/eyebrow';
import { ImportantBadge } from '@/components/important-badge';
import { ItemTags } from '@/components/item-tags';
import { SectionHeading } from '@/components/section-heading';
import { domainNames } from '@/lib/domains';
import { getDb } from '@/lib/server';
import { clock, fullTime, longDay, relative } from '@/lib/time';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };
type Row = EventDetail['timeline'][number];

const detailOf = cache((id: number) => getEventDetail(getDb(), id));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  return Number.isInteger(id) && id > 0 ? detailOf(id) : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load(params);
  return {
    title: detail?.event.titleZh ?? '事件',
    description: detail?.event.summaryZh ?? undefined,
  };
}

function groupByDay(timeline: Row[]) {
  const groups: { label: string; rows: Row[] }[] = [];
  for (const row of timeline) {
    const label = row.reportAt ? longDay(row.reportAt) : '时间未知';
    const last = groups.at(-1);
    if (last?.label === label) last.rows.push(row);
    else groups.push({ label, rows: [row] });
  }
  return groups;
}

function sourceMix(timeline: Row[]) {
  const byType = new Map<Row['sourceType'], Set<string>>();
  for (const row of timeline) {
    const names = byType.get(row.sourceType) ?? new Set();
    names.add(row.sourceName);
    byType.set(row.sourceType, names);
  }
  return [...byType]
    .map(([type, names]) => ({ type, count: names.size }))
    .sort((a, b) => b.count - a.count);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 py-2.5">
      <dt className="text-subtle-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ItemRef({ row }: { row: Row | undefined }) {
  if (!row) return <span className="text-subtle-foreground">暂无</span>;
  return (
    <Link href={itemPath(row.id)} className="hl">
      {row.sourceName}
      <span className="block text-xs text-subtle-foreground tabular-nums">
        {row.reportAt ? fullTime(row.reportAt) : '时间未知'}
      </span>
    </Link>
  );
}

function Mark({ brand = false, children }: { brand?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-xs border px-1 py-px text-[0.6875rem] leading-none font-semibold',
        brand ? 'border-foreground bg-brand text-foreground' : 'border-input text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

export default async function EventPage({ params }: Props) {
  const detail = await load(params);
  if (!detail) notFound();
  const { event, timeline } = detail;
  const [topics, names] = await Promise.all([listEventTopics(getDb(), event.id), domainNames()]);
  const firstReport = timeline.find((row) => row.id === event.firstReportItemId);
  const official = timeline.find((row) => row.id === event.officialItemId);
  const mix = sourceMix(timeline);
  const mixMax = mix[0]?.count ?? 1;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <article className="min-w-0">
        <header>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-subtle-foreground">
            <Eyebrow href="/hot">事件</Eyebrow>
            {event.importance >= IMPORTANT_THRESHOLD ? <ImportantBadge /> : null}
            <span>{event.domains.map((domain) => names[domain] ?? domain).join(' / ')}</span>
          </div>
          <h1 className="mt-3 text-[1.75rem] leading-[1.3] font-black text-balance md:text-[2.375rem]">
            {event.titleZh}
          </h1>
          {event.summaryZh ? (
            <p className="mt-4 text-[1.0625rem] leading-[1.85] font-medium text-pretty md:text-lg">
              {event.summaryZh}
            </p>
          ) : null}
          <EventSignals event={event} className="mt-5" />
        </header>

        <section className="mt-10">
          <SectionHeading title="时间线" aside={`${timeline.length} 个条目`} />
          {groupByDay(timeline).map((group) => (
            <div key={group.label}>
              <h3 className="mt-6 mb-1 text-sm font-bold tracking-wider text-muted-foreground">
                {group.label}
              </h3>
              <ol className="ml-1 border-l pl-6">
                {group.rows.map((row) => (
                  <li key={row.id} className="relative py-3">
                    <span
                      className={cn(
                        'absolute top-[1.0rem] -left-[30.5px] size-3 rounded-full border-2 border-foreground ring-4 ring-background',
                        row.isOfficial ? 'bg-brand' : 'bg-card',
                      )}
                    />
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-subtle-foreground">
                      <time className="font-semibold text-muted-foreground tabular-nums">
                        {row.reportAt ? clock(row.reportAt) : '—'}
                      </time>
                      <span className="font-medium text-foreground/85">{row.sourceName}</span>
                      <span>{SOURCE_TYPE_LABELS[row.sourceType]}</span>
                      {row.id === event.firstReportItemId ? <Mark>首报</Mark> : null}
                      {row.isOfficial ? <Mark brand>官方发布</Mark> : null}
                      <ItemTags tags={row.tags} />
                    </div>
                    <Link
                      href={itemPath(row.id)}
                      className="mt-1 block text-[1.0625rem] leading-normal font-semibold link-ul"
                    >
                      {row.titleZh ?? row.title}
                    </Link>
                    {row.summaryZh ? (
                      <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {row.summaryZh}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      </article>

      <aside className="flex flex-col gap-8">
        <section>
          <SectionHeading title="概况" />
          <dl className="frame mt-4 px-4 text-sm [&>*+*]:rule-dots">
            <Fact label="首报">
              <ItemRef row={firstReport} />
            </Fact>
            <Fact label="官方发布">
              <ItemRef row={official} />
            </Fact>
            <Fact label="最新报道">{relative(event.lastItemAt)}</Fact>
            <Fact label="重要度">
              <span className="tabular-nums">{event.importance}</span>
              <span className="ml-2 text-xs text-subtle-foreground">
                达到 {IMPORTANT_THRESHOLD} 标为重要
              </span>
            </Fact>
            {event.bestTier ? <Fact label="最高信源级别">{event.bestTier} 级</Fact> : null}
          </dl>
        </section>

        <section>
          <SectionHeading title="信源构成" aside={`${event.sourceCount} 个信源`} />
          <ul className="pt-2 text-sm">
            {mix.map(({ type, count }) => (
              <li
                key={type}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)_1.5rem] items-center gap-3 py-1.5"
              >
                <span>{SOURCE_TYPE_LABELS[type]}</span>
                <span className="h-[5px] overflow-hidden rounded-full bg-border">
                  <span
                    className="block h-full rounded-full bg-foreground/70"
                    style={{ width: `${Math.round((count / mixMax) * 100)}%` }}
                  />
                </span>
                <span className="text-right text-xs tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </section>

        {topics.length > 0 ? (
          <section>
            <SectionHeading title="所属话题" />
            <ul className="frame mt-4 px-4 [&>*+*]:rule-dots">
              {topics.map((topic) => (
                <li key={topic.id}>
                  <Link
                    href={topicPath(topic.id)}
                    className="block py-2.5 text-[0.9375rem] font-semibold link-ul"
                  >
                    {topic.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

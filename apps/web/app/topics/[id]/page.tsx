import { getTopic, getTopicSeries, listTopicEvents, listTrendAnalyses } from '@sheepfold/db';
import { shanghaiDay, shiftDay, topicPath } from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { cache, type ReactNode } from 'react';
import { EventRow } from '@/components/event-row';
import { Eyebrow } from '@/components/eyebrow';
import { Markdown } from '@/components/markdown';
import { SectionHeading } from '@/components/section-heading';
import { TopicTrendChart } from '@/components/topic-charts';
import { Change, TopicMovers } from '@/components/topic-movers';
import { domainNames } from '@/lib/domains';
import { getDb } from '@/lib/server';
import { weekOverWeek } from '@/lib/topics';

export const dynamic = 'force-dynamic';

const DAYS = 90;
const MIN_CHART_DAYS = 14;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ week?: string }>;
};

const topicOf = cache((id: number) => getTopic(getDb(), id));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  return Number.isInteger(id) && id > 0 ? { id, topic: await topicOf(id) } : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const topic = (await load(params))?.topic;
  return { title: topic?.name ?? '话题', description: topic?.description };
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-subtle-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

export default async function TopicPage({ params, searchParams }: Props) {
  const loaded = await load(params);
  if (!loaded?.topic) notFound();
  const { topic } = loaded;
  if (topic.id !== loaded.id) redirect(topicPath(topic.id));

  const db = getDb();
  const now = new Date();
  const today = shanghaiDay(now);
  const [series, analyses, events, names] = await Promise.all([
    getTopicSeries(db, [topic.id], shiftDay(today, -(DAYS - 1)), today),
    listTrendAnalyses(db, topic.id, 26),
    listTopicEvents(db, topic.id, new Date(now.getTime() - DAYS * 86_400_000), 50),
    domainNames(),
  ]);
  const { week } = await searchParams;
  const analysis = analyses.find((a) => a.weekStart === week) ?? analyses[0];
  const daily = series.get(topic.id) ?? [];
  const firstActive = daily.findIndex((d) => d.buzz > 0);
  const chart = daily.slice(
    Math.max(
      0,
      Math.min(firstActive < 0 ? daily.length : firstActive - 2, daily.length - MIN_CHART_DAYS),
    ),
  );
  const { recent, change } = weekOverWeek(daily);

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="flex min-w-0 flex-col gap-10">
        <header>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-subtle-foreground">
            <Eyebrow href="/trends">话题</Eyebrow>
            <span>{topic.domains.map((domain) => names[domain] ?? domain).join(' / ')}</span>
            {topic.status === 'archived' ? <span>已归档</span> : null}
          </div>
          <h1 className="mt-3 text-[1.75rem] leading-[1.3] font-black md:text-[2.375rem]">
            {topic.name}
          </h1>
          <p className="mt-3 text-[0.9375rem] leading-[1.8] text-muted-foreground">
            {topic.description}
          </p>
          <dl className="mt-6 flex flex-wrap gap-x-12 gap-y-4">
            <Stat label="近 7 天讨论度">{Math.round(recent)}</Stat>
            <Stat label="相对前 7 天">
              <Change value={change} />
            </Stat>
            <Stat label={`近 ${DAYS} 天的事件`}>
              {events.length}
              {events.length === 50 ? '+' : ''}
            </Stat>
          </dl>
        </header>

        <section>
          <SectionHeading title="每天的讨论度" aside={`近 ${chart.length} 天`} />
          <div className="pt-5">
            <TopicTrendChart data={chart} />
          </div>
        </section>

        {analysis ? (
          <section>
            <SectionHeading
              title="趋势解读"
              aside={`${analysis.weekStart} 至 ${shiftDay(analysis.weekStart, 6)}`}
            />
            <h2 className="mt-6 text-2xl leading-[1.35] font-black md:text-[1.75rem]">
              {analysis.title}
            </h2>
            <Markdown className="mt-4">{analysis.content}</Markdown>
          </section>
        ) : null}

        <section>
          <SectionHeading title="事件" aside={`近 ${DAYS} 天`} />
          {events.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">
              近 {DAYS} 天还没有事件归入这个话题。
            </p>
          ) : (
            <div className="frame mt-4 px-5 [&>*+*]:rule-dots">
              {events.map((event) => (
                <EventRow key={event.id} event={event} />
              ))}
            </div>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-8">
        {analyses.length > 1 ? (
          <section>
            <SectionHeading title="各期解读" aside={`${analyses.length} 期`} />
            <ul className="frame mt-4 px-4 [&>*+*]:rule-dots">
              {analyses.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`${topicPath(topic.id)}?week=${a.weekStart}`}
                    className={cn(
                      'block py-2.5 link-ul',
                      a.id === analysis?.id ? 'font-bold underline' : '',
                    )}
                  >
                    <span className="block text-xs text-subtle-foreground tabular-nums">
                      {a.weekStart} 那一周
                    </span>
                    <span className="text-[0.9375rem] leading-normal font-semibold">{a.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <TopicMovers title="其他话题" exclude={topic.id} />
      </aside>
    </div>
  );
}

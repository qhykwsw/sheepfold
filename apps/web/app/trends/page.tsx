import { topicPath } from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FrameCard } from '@/components/frame-card';
import { PageHeader } from '@/components/page-header';
import { SectionHeading } from '@/components/section-heading';
import { TopicSparkline } from '@/components/topic-charts';
import { Change } from '@/components/topic-movers';
import { TopicRadar } from '@/components/topic-radar';
import { activeDomains, domainNames } from '@/lib/domains';
import { topicTrends } from '@/lib/topics';

export const metadata: Metadata = { title: '趋势' };
export const dynamic = 'force-dynamic';

export default async function TrendsPage() {
  const [rows, names, domains] = await Promise.all([topicTrends(), domainNames(), activeDomains()]);
  const top = new Map(
    domains.map((domain) => [
      domain.slug,
      Math.max(
        0,
        ...rows.filter((row) => row.topic.domains.includes(domain.slug)).map((row) => row.recent),
      ),
    ]),
  );
  const barWidth = (recent: number, topicDomains: readonly string[]) => {
    const ceiling = Math.min(
      ...topicDomains.map((slug) => top.get(slug) ?? 0).filter((value) => value > 0),
    );
    return Number.isFinite(ceiling) ? Math.max(2, Math.min(100, (recent / ceiling) * 100)) : 0;
  };

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="趋势" description="长期话题的讨论度和涨跌" />

      {rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">话题还在整理中。</p>
      ) : (
        <>
          <section className="flex flex-col gap-5">
            <SectionHeading title="话题雷达" />
            <div className="grid gap-5 lg:grid-cols-2">
              {domains.map((domain) => {
                const topics = rows.filter(({ topic }) => topic.domains.includes(domain.slug));
                if (topics.length === 0) return null;
                return (
                  <FrameCard key={domain.slug} title={domain.name} className="min-w-0">
                    <div className="py-2">
                      <TopicRadar
                        topics={topics.map(({ topic, recent, change }) => ({
                          id: topic.id,
                          name: topic.name,
                          recent,
                          change,
                        }))}
                      />
                    </div>
                  </FrameCard>
                );
              })}
            </div>
          </section>

          <section>
            <SectionHeading title="全部话题" aside={`${rows.length} 个`} />
            <div className="frame mt-4 overflow-hidden">
              <div className="hidden grid-cols-[2rem_minmax(0,1fr)_8rem_13rem_4rem] gap-x-6 border-b-[2.5px] border-foreground bg-brand px-5 py-2.5 text-xs font-bold md:grid">
                <span>#</span>
                <span>话题</span>
                <span>近 30 天</span>
                <span>近 7 天讨论度</span>
                <span className="text-right">涨跌</span>
              </div>
              <ol className="px-5 [&>*+*]:rule-dots">
                {rows.map(({ topic, days, recent, change, analysis }, index) => (
                  <li
                    key={topic.id}
                    className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-x-4 gap-y-2 py-4 md:grid-cols-[2rem_minmax(0,1fr)_8rem_13rem_4rem] md:gap-x-6"
                  >
                    <span className="hidden text-sm text-subtle-foreground tabular-nums md:block">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <Link href={topicPath(topic.id)} className="text-[1.125rem] font-bold hl">
                          {topic.name}
                        </Link>
                        <span className="text-xs text-subtle-foreground">
                          {topic.domains.map((domain) => names[domain] ?? domain).join(' / ')}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">
                        {topic.description}
                      </p>
                      {analysis ? (
                        <Link
                          href={topicPath(topic.id)}
                          className="mt-0.5 line-clamp-1 text-sm font-medium underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
                        >
                          趋势解读：{analysis.title}
                        </Link>
                      ) : null}
                    </div>
                    <TopicSparkline
                      data={days}
                      tone={change === null ? 'flat' : change >= 0 ? 'rise' : 'fall'}
                      className="hidden h-9 w-32 md:block"
                    />
                    <div className="hidden items-center gap-3 md:flex">
                      <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-border">
                        <span
                          className="block h-full rounded-full bg-foreground/70"
                          style={{ width: `${barWidth(recent, topic.domains)}%` }}
                        />
                      </span>
                      <span className="w-12 text-right text-sm font-semibold tabular-nums">
                        {Math.round(recent)}
                      </span>
                    </div>
                    <Change value={change} className="text-right tabular-nums text-sm" />
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

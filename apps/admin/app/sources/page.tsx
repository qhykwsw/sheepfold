import { getDomainNames, getHealthSummary, listSourceHealth } from '@sheepfold/db';
import { SOURCE_TYPE_LABELS } from '@sheepfold/domain';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DetailSheet, DetailSkeleton } from '@/components/console/detail-sheet';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Panel } from '@/components/console/panel';
import { StatTile } from '@/components/console/stat-tile';
import { SourceDetail } from '@/components/source-detail';
import { SourcesView } from '@/components/sources-view';
import { DomainTags, HealthPill } from '@/components/status';
import { int } from '@/lib/format';
import { resolveClock } from '@/lib/now';
import { getDb } from '@/lib/server';
import { dayOf } from '@/lib/format';

export const metadata: Metadata = { title: '信源' };
export const dynamic = 'force-dynamic';

export default async function SourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string }>;
}) {
  const db = getDb();
  const { source: slug } = await searchParams;
  const [rows, summary, domainNames, clock] = await Promise.all([
    listSourceHealth(db),
    getHealthSummary(db),
    getDomainNames(db),
    resolveClock(db),
  ]);
  const selected = slug ? rows.find((row) => row.slug === slug) : undefined;
  const { sources, items } = summary;
  const tile = 'col-span-6 md:col-span-4 xl:col-span-2';

  return (
    <PageShell
      title="信源"
      desc="每个信源最近一次成功的时间、连续失败次数和近 7 天抓到的条目。连续失败 3 次算失效，agent 每小时自动修；点一行看配置、最近的抓取和条目"
    >
      <CardGrid>
        <StatTile
          className={tile}
          label="在采信源"
          value={int(sources.enabled)}
          foot={`共 ${int(sources.total)} 个，停用 ${int(sources.total - sources.enabled)} 个`}
        />
        <StatTile className={tile} label="健康" value={int(sources.healthy)} />
        <StatTile
          className={tile}
          label="失败中"
          value={int(sources.failing)}
          tone={sources.failing > 0 ? 'warn' : undefined}
          foot="连续失败 1–2 次"
        />
        <StatTile
          className={tile}
          label="失效"
          value={int(sources.broken)}
          tone={sources.broken > 0 ? 'bad' : undefined}
          foot="连续失败 3 次以上"
        />
        <StatTile
          className={tile}
          label="待抓取"
          value={int(sources.pending)}
          foot="新加或刚换配置"
        />
        <StatTile
          className={tile}
          label="条目"
          value={int(items.total)}
          foot={`近 24 小时新增 ${int(items.last24h)}`}
        />
      </CardGrid>
      <Panel flush className="overflow-hidden">
        <SourcesView rows={rows} domainNames={domainNames} />
      </Panel>
      <DetailSheet
        param="source"
        selected={selected?.slug ?? null}
        title={selected?.name}
        description={
          selected ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <HealthPill health={selected.health} />
              <span>{SOURCE_TYPE_LABELS[selected.type]}</span>
              <DomainTags domains={selected.domains} names={domainNames} />
            </span>
          ) : null
        }
      >
        {selected ? (
          <Suspense key={selected.slug} fallback={<DetailSkeleton />}>
            <SourceDetail slug={selected.slug} today={dayOf(clock.now)} />
          </Suspense>
        ) : null}
      </DetailSheet>
    </PageShell>
  );
}

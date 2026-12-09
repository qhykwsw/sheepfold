import { listFetchDaily, listFetchRuns, listSourceHealth } from '@sheepfold/db';
import { dayRange, RUN_STATUSES, type RunStatus } from '@sheepfold/domain';
import type { Metadata } from 'next';
import { FetchChart } from '@/components/charts';
import { PageShell } from '@/components/console/page-shell';
import { Pager } from '@/components/console/pager';
import { Panel, PanelHead, PanelLink } from '@/components/console/panel';
import { RunsFilter } from '@/components/runs-filter';
import { RunsTable } from '@/components/runs-table';
import { dayOf, int } from '@/lib/format';
import { resolveClock } from '@/lib/now';
import { fillDays, lastDays } from '@/lib/overview';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '抓取记录' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

export default async function RunsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; status?: string; page?: string }>;
}) {
  const db = getDb();
  const params = await searchParams;
  const [sources, clock] = await Promise.all([listSourceHealth(db), resolveClock(db)]);
  const source = params.source ? sources.find((s) => s.slug === params.source) : undefined;
  const status = RUN_STATUSES.includes(params.status as RunStatus)
    ? (params.status as RunStatus)
    : undefined;
  const page = Math.max(1, Number(params.page) || 1);
  const today = dayOf(clock.now);
  const fortnight = lastDays(today, 14);

  const [{ rows, total }, daily] = await Promise.all([
    listFetchRuns(db, {
      sourceId: source?.id,
      status,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    listFetchDaily(db, dayRange(fortnight[0]!).from, source?.id),
  ]);
  const days = fillDays(fortnight, daily, (day) => ({ day, succeeded: 0, failed: 0, running: 0 }));
  const succeeded = days.reduce((sum, d) => sum + d.succeeded, 0);
  const failed = days.reduce((sum, d) => sum + d.failed, 0);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (target: number) => {
    const next = new URLSearchParams();
    if (source) next.set('source', source.slug);
    if (status) next.set('status', status);
    next.set('page', String(target));
    return `/runs?${next.toString()}`;
  };

  return (
    <PageShell
      title="抓取记录"
      desc="每个信源每次抓取的结果。调度每分钟看一次哪些信源到点了；连续失败 3 次的信源算失效，交给 agent 修"
    >
      <Panel>
        <PanelHead
          title={source ? `${source.name}：每天抓取` : '每天抓取'}
          sub={
            <>
              近 14 天{' '}
              <b className="font-semibold text-foreground tabular-nums">
                {int(succeeded + failed)}
              </b>{' '}
              次，失败 <b className="font-semibold text-foreground tabular-nums">{int(failed)}</b>{' '}
              次
              {succeeded + failed > 0
                ? `（${((failed / (succeeded + failed)) * 100).toFixed(1)}%）`
                : ''}
            </>
          }
          right={
            source ? <PanelLink href={`/sources?source=${source.slug}`}>看信源</PanelLink> : null
          }
        />
        <div className="mt-3">
          <FetchChart days={days} today={today} />
        </div>
      </Panel>
      <Panel flush className="overflow-hidden">
        <div className="border-b-2 border-foreground px-4 py-3 max-md:px-3">
          <RunsFilter sources={sources.map((s) => ({ slug: s.slug, name: s.name }))} />
        </div>
        <RunsTable rows={rows} today={today} />
        <Pager page={page} pageCount={pageCount} total={total} unit="次抓取" href={href} />
      </Panel>
    </PageShell>
  );
}

import { Badge } from '@sheepfold/ui/components/badge';
import {
  listEarningsCalendar,
  listEarningsReports,
  type EarningsReportCard,
  type EarningsCalendarRow,
} from '@sheepfold/db';
import {
  columnDomains,
  EARNINGS_WINDOW_DAYS,
  earningsReportPath,
  shanghaiDay,
  shiftDay,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { QueryTabs } from '@/components/query-tabs';
import { SectionHeading } from '@/components/section-heading';
import { Yoy } from '@/components/yoy';
import { activeDomains } from '@/lib/domains';
import { amountText, profitTurn } from '@/lib/earnings';
import { getDb } from '@/lib/server';
import { calendarDay } from '@/lib/time';

export const metadata: Metadata = { title: '财报' };
export const dynamic = 'force-dynamic';

const UPCOMING_DAYS = 60;

function UpcomingBadges({ detail }: { detail: EarningsCalendarRow['detail'] }) {
  return (
    <>
      <Badge variant="outline">{String(detail.market)}</Badge>
      {detail.confirmed === false ? <Badge variant="outline">推算日期</Badge> : null}
      {typeof detail.timing === 'string' ? <Badge variant="outline">{detail.timing}</Badge> : null}
    </>
  );
}

function ReportRow({ report }: { report: EarningsReportCard }) {
  return (
    <li>
      <Link
        href={earningsReportPath(report.id)}
        className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]"
      >
        <span className="col-span-2 text-xs text-subtle-foreground tabular-nums sm:col-span-1">
          {report.disclosedOn}
        </span>
        <span className="min-w-0">
          <span className="font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
            {report.companyName}
          </span>
          <span className="ml-2 text-sm text-muted-foreground">{report.periodLabel}</span>
        </span>
        <span className="text-right text-sm whitespace-nowrap">
          <span className="tabular-nums">{amountText(report.revenue, report.currency)}</span>
          <Yoy value={report.revenueYoy} className="ml-2 inline-block min-w-[3.5rem] text-xs" />
        </span>
        <span className="col-span-2 text-xs text-subtle-foreground sm:col-start-2">
          净利润{' '}
          <span className="tabular-nums">{amountText(report.netIncome, report.currency)}</span>
          <Yoy
            value={report.netIncomeYoy}
            note={profitTurn(report.netIncome, report.netIncomePrevious)}
            className="ml-1.5"
          />
        </span>
      </Link>
    </li>
  );
}

export default async function EarningsPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; company?: string }>;
}) {
  const db = getDb();
  const today = shanghaiDay(new Date());
  const since = shiftDay(today, -EARNINGS_WINDOW_DAYS);
  const [params, active] = await Promise.all([searchParams, activeDomains()]);
  const domains = active.filter((domain) => columnDomains('earnings').includes(domain.slug));
  const domain = domains.find((item) => item.slug === params.d);
  const slugs = domain ? [domain.slug] : domains.map((item) => item.slug);
  const [scheduled, reports] = await Promise.all([
    listEarningsCalendar(db, today, shiftDay(today, UPCOMING_DAYS)),
    listEarningsReports(db, since, slugs),
  ]);
  const upcoming = scheduled.filter(
    (row) =>
      row.detail.disclosed !== true &&
      (typeof row.detail.domain !== 'string' || slugs.includes(row.detail.domain)),
  );
  const companies = [
    ...new Map(reports.map((report) => [report.company, report.companyName])).entries(),
  ].map(([value, label]) => ({ value, label }));
  const shown = companies.some((company) => company.value === params.company)
    ? reports.filter((report) => report.company === params.company)
    : reports;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="财报"
        description={<>游戏和 AI 相关上市公司的财报</>}
      />

      <section className="flex flex-col gap-3">
        <SectionHeading title="最近一年" aside={`${reports.length} 份`} />
        <Suspense>
          {domains.length > 1 ? (
            <QueryTabs
              param="d"
              options={[
                { value: 'all', label: '全部' },
                ...domains.map((item) => ({ value: item.slug, label: item.name })),
              ]}
              defaultValue="all"
              resets={['company']}
            />
          ) : null}
        </Suspense>

        {upcoming.length > 0 ? (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-[0.2em] text-subtle-foreground">
              即将披露
            </p>
            <ul className="frame mt-4 px-5 text-sm [&>*+*]:rule-dots">
              {upcoming.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span
                    className={
                      row.date === today
                        ? 'w-28 shrink-0 font-bold whitespace-nowrap'
                        : 'w-28 shrink-0 whitespace-nowrap text-muted-foreground'
                    }
                  >
                    {calendarDay(row.date)}
                  </span>
                  <span>{row.title}</span>
                  <UpcomingBadges detail={row.detail} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">财报还在获取中。</p>
        ) : (
          <>
            <Suspense>
              <QueryTabs
                param="company"
                options={[{ value: 'all', label: '全部公司' }, ...companies]}
                defaultValue="all"
              />
            </Suspense>
            <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
              {shown.map((report) => (
                <ReportRow key={report.id} report={report} />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

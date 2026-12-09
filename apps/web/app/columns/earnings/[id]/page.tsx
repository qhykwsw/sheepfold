import { getEarningsReport } from '@sheepfold/db';
import { COLUMN_PATHS, EARNINGS_MARKET_LABELS, eventPath } from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Eyebrow } from '@/components/eyebrow';
import { SectionHeading } from '@/components/section-heading';
import { Yoy } from '@/components/yoy';
import { amountText, profitTurn } from '@/lib/earnings';
import { getDb } from '@/lib/server';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const reportOf = cache((id: number) => getEarningsReport(getDb(), id));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  return Number.isInteger(id) && id > 0 ? reportOf(id) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load(params);
  return {
    title: found ? `${found.report.companyName} ${found.report.periodLabel}财报` : '财报',
    description: found?.report.summaryZh || undefined,
  };
}

function Figure({
  label,
  amount,
  yoy,
  note,
}: {
  label: string;
  amount: string;
  yoy: number | null;
  note?: string | null;
}) {
  return (
    <div className="border-t-[3px] border-foreground pt-2.5">
      <p className="text-xs text-subtle-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{amount}</p>
      <p className="mt-0.5 text-sm">
        <span className="mr-2 text-xs text-subtle-foreground">同比</span>
        {yoy === null && !note ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <Yoy value={yoy} note={note} />
        )}
      </p>
    </div>
  );
}

export default async function EarningsReportPage({ params }: Props) {
  const found = await load(params);
  if (!found) notFound();
  const { report, events } = found;
  const figures = [
    { label: '营业收入', value: report.revenue, yoy: report.revenueYoy, note: null },
    {
      label: '净利润',
      value: report.netIncome,
      yoy: report.netIncomeYoy,
      note: profitTurn(report.netIncome, report.netIncomePrevious),
    },
    ...(report.segmentRevenue !== null
      ? [
          {
            label: report.segmentLabel ?? '重点业务收入',
            value: report.segmentRevenue,
            yoy: report.segmentRevenueYoy,
            note: null,
          },
        ]
      : []),
  ].filter((figure) => figure.value !== null);

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <header>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-subtle-foreground">
          <Eyebrow href={COLUMN_PATHS.earnings}>财报</Eyebrow>
          <span className="tabular-nums">{report.disclosedOn} 披露</span>
        </div>
        <h1 className="mt-3 text-[1.75rem] leading-[1.3] font-black md:text-[2.25rem]">
          {report.companyName} {report.periodLabel}财报
        </h1>
        {report.summaryZh ? (
          <p className="mt-3 leading-relaxed text-muted-foreground">{report.summaryZh}</p>
        ) : null}
      </header>

      {figures.length > 0 ? (
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
          {figures.map((figure) => (
            <Figure
              key={figure.label}
              label={figure.label}
              amount={amountText(figure.value, report.currency)}
              yoy={figure.yoy}
              note={figure.note}
            />
          ))}
        </div>
      ) : null}

      {report.keyPoints.length > 0 ? (
        <section>
          <SectionHeading title="要点" />
          <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 leading-relaxed marker:text-foreground">
            {report.keyPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <SectionHeading title="原文" />
        <ul className="frame mt-4 px-5 text-sm [&>*+*]:rule-dots">
          {report.documents.map((document) => (
            <li key={document.url} className="py-2.5">
              <a
                href={document.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-baseline gap-2 link-ul"
              >
                <span className="shrink-0 text-xs text-subtle-foreground">
                  {EARNINGS_MARKET_LABELS[document.market]}
                </span>
                <span>{document.title}</span>
                <ExternalLink className="size-3.5 shrink-0 self-center" />
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs leading-relaxed text-subtle-foreground">
          由模型从原文读出，以原文为准
        </p>
      </section>

      {events.length > 0 ? (
        <section>
          <SectionHeading title="相关事件" />
          <ul className="frame mt-4 px-5 text-sm [&>*+*]:rule-dots">
            {events.map((event) => (
              <li key={event.id} className="py-2.5">
                <Link href={eventPath(event.id)} className="hl">
                  {event.title}
                  <span className="ml-2 text-xs text-subtle-foreground">
                    {event.itemCount} 个条目
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

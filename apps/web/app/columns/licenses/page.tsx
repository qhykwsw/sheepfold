import { Badge } from '@sheepfold/ui/components/badge';
import { listLicenseBatches } from '@sheepfold/db';
import { EARNINGS_WINDOW_DAYS, licenseBatchPath, shanghaiDay, shiftDay } from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LicenseChart } from '@/components/license-chart';
import { PageHeader } from '@/components/page-header';
import { SectionHeading } from '@/components/section-heading';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '版号' };
export const dynamic = 'force-dynamic';

const WINDOW_DAYS = EARNINGS_WINDOW_DAYS;

export default async function LicensesPage() {
  const since = shiftDay(shanghaiDay(new Date()), -WINDOW_DAYS);
  const batches = (await listLicenseBatches(getDb(), 80)).filter((batch) => batch.date >= since);
  const monthly = batches
    .filter((batch) => batch.subject === '国产')
    .map((batch) => ({ month: batch.date.slice(0, 7), count: batch.count }))
    .reverse();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="版号"
        description={<>国家新闻出版署最近一年的游戏审批批次：国产、进口和变更</>}
      />

      {monthly.length > 0 ? (
        <section>
          <SectionHeading title="国产网络游戏每月过审数量" />
          <div className="pt-3">
            <LicenseChart data={monthly} />
          </div>
        </section>
      ) : null}

      <section>
        <SectionHeading title="审批批次" aside={`最近一年 ${batches.length} 批`} />
        {batches.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">版号批次还在获取中。</p>
        ) : (
          <div className="frame mt-4 flex flex-col px-5 [&>*+*]:rule-dots">
            {batches.map((batch) => (
              <Link
                key={batch.id}
                href={licenseBatchPath(batch.id)}
                className="flex items-center gap-3 py-3 text-sm link-ul"
              >
                <span className="w-24 shrink-0 text-muted-foreground tabular-nums">
                  {batch.date}
                </span>
                <Badge variant="outline">{batch.subject}</Badge>
                <span className="min-w-0 flex-1 truncate">{batch.title}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {batch.count} 款
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

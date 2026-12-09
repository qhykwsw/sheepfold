import {
  getMobileChart,
  listLicenseBatches,
  getMobileRevenueBounds,
  getMobileRevenueRanking,
  listPcPartBoard,
  pcPartMovers,
} from '@sheepfold/db';
import {
  COLUMN_PATHS,
  earningsReportPath,
  licenseBatchPath,
  mobileGamePath,
  PC_PART_CATEGORY_LABELS,
  pcPartPath,
  resolveMobileRevenueWindow,
} from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import { PcPartChange } from '@/components/pc-part-change';
import { Yoy } from '@/components/yoy';
import { loadRecentEarnings } from '@/lib/column-digest';
import { amountText } from '@/lib/earnings';
import { roughRevenue } from '@/lib/mobile-revenue';
import { priceText } from '@/lib/pc-parts';
import { getDb } from '@/lib/server';
import { Cover, Empty, FILL_ITEM, FILL_LIST, Panel } from './panel';

const EARNINGS_ROWS = 4;
const MOBILE_ROWS = 7;
const PC_PART_PER_COLUMN = 7;
const PC_PART_ROWS = PC_PART_PER_COLUMN * 2;
const LICENSE_ROWS = 7;
const LICENSE_SUBJECT_ORDER = ['国产', '进口', '变更'];

export async function EarningsPanel({ domain }: { domain: string }) {
  const earnings = await loadRecentEarnings(EARNINGS_ROWS);
  return (
    <Panel
      href={COLUMN_PATHS.earnings}
      domain={domain}
      title="财报"
      note="最近披露"
      className="lg:col-span-5"
    >
      {earnings.length === 0 ? (
        <Empty>财报还在获取中</Empty>
      ) : (
        <ul className={cn(FILL_LIST, 'divide-y text-sm')}>
          {earnings.map((report) => (
            <li key={report.id} className={cn(FILL_ITEM, 'py-2')}>
              <Link
                href={earningsReportPath(report.id)}
                className="group grid grid-cols-[2.75rem_minmax(0,1fr)] items-baseline gap-x-2"
              >
                <span className="text-xs text-subtle-foreground tabular-nums">
                  {report.disclosedOn.slice(5)}
                </span>
                <span className="truncate font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
                  {report.companyName}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {report.periodLabel}
                  </span>
                </span>
                <span className="col-start-2 text-xs text-muted-foreground tabular-nums">
                  营收 {amountText(report.revenue, report.currency)}
                  <Yoy value={report.revenueYoy} className="ml-1.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export async function PcPartsPanel({ domain }: { domain: string }) {
  const movers = pcPartMovers(await listPcPartBoard(getDb(), new Date()), PC_PART_ROWS);
  const columns = [movers.slice(0, PC_PART_PER_COLUMN), movers.slice(PC_PART_PER_COLUMN)];
  return (
    <Panel
      href={COLUMN_PATHS.pcParts}
      domain={domain}
      title="配件行情"
      note="京东自营到手价 · 30 天涨跌幅最大"
      className="lg:col-span-12"
    >
      {movers.length === 0 ? (
        <Empty>价格还在采集中，有 30 天的价格后这里列出涨跌最大的型号</Empty>
      ) : (
        <div className="grid flex-1 gap-x-10 lg:grid-cols-2">
          {columns.map((rows, index) =>
            rows.length > 0 ? (
              <ol key={index} className={cn(FILL_LIST, 'divide-y', index > 0 && 'max-lg:hidden')}>
                {rows.map((row) => (
                  <li key={row.id} className={FILL_ITEM}>
                    <Link
                      href={pcPartPath(row.id)}
                      className="group grid grid-cols-[minmax(0,1fr)_auto_4rem] items-baseline gap-3 py-[7px] text-sm"
                    >
                      <span className="truncate">
                        <span className="font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
                          {row.name}
                        </span>
                        <span className="ml-2 text-xs text-subtle-foreground">
                          {PC_PART_CATEGORY_LABELS[row.category]}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {row.lowest ? priceText(row.lowest.price) : ''}
                      </span>
                      <PcPartChange
                        value={row.change30}
                        className="text-right text-xs font-semibold"
                      />
                    </Link>
                  </li>
                ))}
              </ol>
            ) : null,
          )}
        </div>
      )}
    </Panel>
  );
}

async function mobileTop() {
  const db = getDb();
  const bounds = await getMobileRevenueBounds(db);
  if (bounds.lastRevenueDay) {
    const window = resolveMobileRevenueWindow('month', bounds.lastRevenueDay);
    const rows = await getMobileRevenueRanking(db, window, window.previous, MOBILE_ROWS);
    return {
      note: '本月至今 · 估算收入',
      rows: rows.map((row) => ({ ...row, tail: roughRevenue(row.revenue) })),
    };
  }
  const chart = bounds.lastRankDay ? await getMobileChart(db, bounds.lastRankDay, MOBILE_ROWS) : [];
  return { note: 'iOS 畅销榜', rows: chart.map((row) => ({ ...row, tail: '' })) };
}

export async function MobileRevenuePanel({ domain }: { domain: string }) {
  const mobile = await mobileTop();
  return (
    <Panel
      href={COLUMN_PATHS.mobileRevenue}
      domain={domain}
      title="手游收入榜"
      note={mobile.note}
      className="lg:col-span-5"
    >
      {mobile.rows.length === 0 ? (
        <Empty>榜单还在获取中</Empty>
      ) : (
        <ol className={cn(FILL_LIST, 'gap-2')}>
          {mobile.rows.map((row) => (
            <li
              key={row.appId}
              className={cn(
                FILL_ITEM,
                'grid-cols-[1.25rem_1.75rem_minmax(0,1fr)_auto] items-center gap-3 text-sm',
              )}
            >
              <span className="font-bold text-subtle-foreground tabular-nums">{row.rank}</span>
              <Cover src={row.iconUrl} className="size-7 rounded-[22%]" />
              <Link href={mobileGamePath(row.appId)} className="truncate font-medium link-ul">
                {row.name}
                {row.publisher ? (
                  <span className="ml-2 text-xs font-normal text-subtle-foreground">
                    {row.publisher}
                  </span>
                ) : null}
              </Link>
              <span className="text-xs font-semibold tabular-nums">{row.tail}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

export async function LicensesPanel({ domain }: { domain: string }) {
  const batches = (await listLicenseBatches(getDb(), LICENSE_ROWS)).sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      LICENSE_SUBJECT_ORDER.indexOf(a.subject ?? '') -
        LICENSE_SUBJECT_ORDER.indexOf(b.subject ?? ''),
  );
  return (
    <Panel
      href={COLUMN_PATHS.licenses}
      domain={domain}
      title="版号"
      note="最近几批"
      className="lg:col-span-3"
    >
      {batches.length === 0 ? (
        <Empty>版号批次还在获取中</Empty>
      ) : (
        <ol className={cn(FILL_LIST, 'divide-y text-sm')}>
          {batches.map((batch) => (
            <li key={batch.id} className={FILL_ITEM}>
              <Link
                href={licenseBatchPath(batch.id)}
                className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-[7px]"
              >
                <span className="truncate">
                  <span className="text-xs text-subtle-foreground tabular-nums">{batch.date}</span>
                  <span className="ml-2 font-medium decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
                    {batch.subject}
                  </span>
                </span>
                <span className="text-xs font-semibold tabular-nums">{batch.count} 款</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

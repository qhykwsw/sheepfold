export interface MobileGame {
  appId: string;
  name: string;
  publisher: string | null;
  iconUrl: string | null;
  url: string | null;
}

export interface MobileGameRank {
  appId: string;
  rank: number;
}

export const MOBILE_REVENUE_PERIODS = ['yesterday', 'month', 'last_month'] as const;
export type MobileRevenuePeriod = (typeof MOBILE_REVENUE_PERIODS)[number];

export const MOBILE_REVENUE_PERIOD_LABELS: Record<MobileRevenuePeriod, string> = {
  yesterday: '昨日',
  month: '本月至今',
  last_month: '上月',
};

export const MOBILE_REVENUE_MONTHS = 12;

// 苹果公开的榜单接口最多给这么多
export const MOBILE_CHART_SIZE = 100;

export interface DaySpan {
  from: string;
  to: string;
}

export interface MobileRevenueWindow extends DaySpan {
  key: MobileRevenuePeriod | string;
  previous: DaySpan;
}

const monthOf = (day: string) => day.slice(0, 7);
export function shiftMonth(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (value - 1) + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
function monthEnd(month: string): string {
  const [year, value] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(year, value, 0)).getUTCDate()).padStart(2, '0')}`;
}
const fullMonth = (month: string): DaySpan => ({ from: `${month}-01`, to: monthEnd(month) });
const minDay = (a: string, b: string) => (a < b ? a : b);
const dayBefore = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export function resolveMobileRevenueWindow(
  param: string | undefined,
  lastDay: string,
): MobileRevenueWindow {
  const month = monthOf(lastDay);
  if (param === 'yesterday') {
    const before = dayBefore(lastDay);
    return { key: param, from: lastDay, to: lastDay, previous: { from: before, to: before } };
  }
  if (param === 'last_month' || (param && /^\d{4}-\d{2}$/.test(param) && param < month)) {
    const chosen = param === 'last_month' ? shiftMonth(month, -1) : param;
    return { key: param, ...fullMonth(chosen), previous: fullMonth(shiftMonth(chosen, -1)) };
  }
  const previousMonth = shiftMonth(month, -1);
  const sameDay = `${previousMonth}-${lastDay.slice(8)}`;
  return {
    key: 'month',
    from: `${month}-01`,
    to: lastDay,
    previous: { from: `${previousMonth}-01`, to: minDay(sameDay, monthEnd(previousMonth)) },
  };
}

export function selectableMonths(firstDay: string, lastDay: string): string[] {
  const months: string[] = [];
  for (let offset = 1; offset <= MOBILE_REVENUE_MONTHS; offset += 1) {
    const month = shiftMonth(monthOf(lastDay), -offset);
    if (month < monthOf(firstDay)) break;
    months.push(month);
  }
  return months;
}

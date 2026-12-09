import { columnDomains, formatAmount } from '@sheepfold/domain';
import { activeDomains } from './domains';

export function yoyText(yoy: number): string {
  const size = Math.abs(yoy);
  return `${yoy >= 0 ? '+' : '−'}${size >= 100 ? Math.round(size) : size.toFixed(1)}%`;
}

export const amountText = (value: number | null, currency: string | null) =>
  value === null ? '—' : formatAmount(value, currency);

export function profitTurn(netIncome: number | null, previous: number | null): string | null {
  if (netIncome === null || previous === null) return null;
  if (netIncome >= 0 && previous < 0) return '扭亏';
  if (netIncome < 0 && previous >= 0) return '转亏';
  return null;
}

export async function earningsDomainSlugs(): Promise<string[]> {
  const active = new Set((await activeDomains()).map((domain) => domain.slug));
  return columnDomains('earnings').filter((slug) => active.has(slug));
}

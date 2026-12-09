// 一律按北京时间：后台的容器跑在 UTC，不能用跟着进程时区走的 date-fns format
import { shanghaiDay } from '@sheepfold/domain';

const TZ = 'Asia/Shanghai';
const CLOCK = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const SECONDS = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
type When = Date | string;
const toDate = (value: When) => (typeof value === 'string' ? new Date(value) : value);

export const clock = (value: When) => CLOCK.format(toDate(value));

export const fullTime = (value: When) => SECONDS.format(toDate(value));

export const dayOf = (value: When) => shanghaiDay(toDate(value));

export const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

export const weekday = (day: string) =>
  '日一二三四五六'[new Date(`${day}T12:00:00+08:00`).getUTCDay()]!;

export function stamp(value: When, today: string): string {
  const day = dayOf(value);
  return day === today ? clock(value) : `${md(day)} ${clock(value)}`;
}

export function ago(value: When | null | undefined, now: When = new Date()): string {
  if (!value) return '—';
  const diff = Math.round((toDate(now).getTime() - toDate(value).getTime()) / 60_000);
  const minutes = Math.abs(diff);
  const suffix = diff < 0 ? '后' : '前';
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟${suffix}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} 小时${suffix}`;
  return `${Math.round(hours / 24)} 天${suffix}`;
}

export const int = (n: number) => n.toLocaleString('zh-CN');

export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  return `${Math.floor(minutes / 60)} 时 ${minutes % 60} 分`;
}

export function minutes(value: number | null): string {
  if (value === null) return '—';
  if (value < 1) return '<1 分';
  if (value < 90) return `${Math.round(value)} 分`;
  return `${(value / 60).toFixed(1)} 时`;
}

export function delta(now: number, before: number) {
  if (before === 0) return { pct: null, dir: now > 0 ? ('up' as const) : ('flat' as const) };
  const pct = Math.round(((now - before) / before) * 100);
  return { pct, dir: pct > 0 ? ('up' as const) : pct < 0 ? ('down' as const) : ('flat' as const) };
}

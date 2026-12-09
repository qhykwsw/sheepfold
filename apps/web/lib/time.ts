import { tz } from '@date-fns/tz';
import { format, formatDistanceToNowStrict, isToday, isYesterday } from 'date-fns';
import { zhCN } from 'date-fns/locale';

// 一律按北京时间：托管平台上进程常是 UTC，跟着进程时区走会差 8 小时，"今天""昨天"也会分错
const SHANGHAI = tz('Asia/Shanghai');

export function dayLabel(date: Date): string {
  if (isToday(date, { in: SHANGHAI })) return '今天';
  if (isYesterday(date, { in: SHANGHAI })) return '昨天';
  return format(date, 'M 月 d 日', { in: SHANGHAI });
}

export function chartDay(date: Date): string {
  return format(date, 'M/d', { in: SHANGHAI });
}

export function chartMoment(date: Date): string {
  return format(date, 'M 月 d 日 HH:mm', { in: SHANGHAI });
}

export function yearMonth(date: Date): string {
  return format(date, 'yyyy 年 M 月', { in: SHANGHAI });
}

export function clock(date: Date): string {
  return format(date, 'HH:mm', { in: SHANGHAI });
}

export function fullTime(date: Date): string {
  return format(date, 'yyyy-MM-dd HH:mm', { in: SHANGHAI });
}

export function relative(date: Date): string {
  return formatDistanceToNowStrict(date, { addSuffix: true, locale: zhCN });
}

export function briefDay(day: string): string {
  return format(new Date(`${day}T00:00:00`), 'M 月 d 日 EEEE', { locale: zhCN });
}

export function calendarDay(day: string): string {
  return format(new Date(`${day}T00:00:00`), 'M 月 d 日 EEE', { locale: zhCN });
}

export function longDay(date: Date): string {
  return format(date, 'M 月 d 日 EEEE', { locale: zhCN, in: SHANGHAI });
}

export function deadlineTime(date: Date, now: Date): string {
  const sameYear = format(date, 'yyyy', { in: SHANGHAI }) === format(now, 'yyyy', { in: SHANGHAI });
  return format(date, sameYear ? 'M 月 d 日 HH:mm' : 'yyyy 年 M 月 d 日 HH:mm', { in: SHANGHAI });
}

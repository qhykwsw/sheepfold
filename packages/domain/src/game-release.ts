import { shanghaiDay } from './event';

export const RELEASE_WINDOWS = [30, 90, 180, 365, null] as const;
export type ReleaseWindow = (typeof RELEASE_WINDOWS)[number];
export const DEFAULT_RELEASE_WINDOW: ReleaseWindow = 90;

export function parseReleaseWindow(value: string | null | undefined): ReleaseWindow {
  if (value === 'all') return null;
  const days = Number(value);
  return RELEASE_WINDOWS.find((w) => w === days) ?? DEFAULT_RELEASE_WINDOW;
}

export const releaseWindowParam = (window: ReleaseWindow) =>
  window === null ? 'all' : String(window);

export function releaseWindowLabel(window: ReleaseWindow): string {
  return window === null ? '不限' : window === 365 ? '1 年' : `${window} 天`;
}

export interface GameRelease {
  status: string;
  releasedOn: string | null;
  releaseDate: string | null;
  createdAt: Date;
}

const daysBetween = (from: Date, now: Date) =>
  (new Date(`${shanghaiDay(now)}T00:00:00+08:00`).getTime() -
    new Date(`${shanghaiDay(from)}T00:00:00+08:00`).getTime()) /
  86_400_000;

function latestDayOf(released: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(released)) return released;
  const month = /^(\d{4})-(\d{2})$/.exec(released);
  if (month) {
    const last = new Date(Date.UTC(Number(month[1]), Number(month[2]), 0)).getUTCDate();
    return `${month[1]}-${month[2]}-${String(last).padStart(2, '0')}`;
  }
  return /^\d{4}$/.test(released) ? `${released}-12-31` : null;
}

export function isNewRelease(game: GameRelease, window: number | null, now: Date): boolean {
  if (window === null || game.status === 'demo' || game.status === 'upcoming') return true;
  if (game.status === 'unlisted') {
    const released = game.releaseDate ? latestDayOf(game.releaseDate) : null;
    const from = released ? new Date(`${released}T00:00:00+08:00`) : game.createdAt;
    return daysBetween(from, now) <= window;
  }
  if (!game.releasedOn) return false;
  return daysBetween(new Date(`${game.releasedOn}T00:00:00+08:00`), now) <= window;
}

const QUARTERS = ['一', '二', '三', '四'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function releaseLabel(game: Omit<GameRelease, 'createdAt'>, now: Date): string | null {
  if (game.status === 'unlisted') return null;
  const thisYear = shanghaiDay(now).slice(0, 4);
  if (game.releasedOn) {
    const [year, month, day] = game.releasedOn.split('-').map(Number);
    const date = `${String(year) === thisYear ? '' : `${year} 年 `}${month} 月 ${day} 日`;
    return game.status === 'released' ? `${date}发售` : `预计 ${date}发售`;
  }
  if (game.status === 'released' || !game.releaseDate) return null;
  const text = game.releaseDate.trim();
  const quarter = text.match(/^Q([1-4]) (\d{4})$/i);
  if (quarter) return `预计 ${quarter[2]} 年第${QUARTERS[Number(quarter[1]) - 1]}季度`;
  const month = text.match(/^([A-Za-z]+) (\d{4})$/);
  const monthIndex = month ? MONTHS.indexOf(month[1]!.slice(0, 3).toLowerCase()) : -1;
  if (month && monthIndex >= 0) return `预计 ${month[2]} 年 ${monthIndex + 1} 月`;
  if (/^\d{4}$/.test(text)) return `预计 ${text} 年`;
  if (/coming soon/i.test(text)) return '即将推出';
  if (/to be announced|tba/i.test(text)) return '发售时间待定';
  return `预计 ${text}`;
}

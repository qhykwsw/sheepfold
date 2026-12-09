import type { CompetitionCard } from '@sheepfold/db';
import { shanghaiDay } from '@sheepfold/domain';

export function daysLeft(competition: Pick<CompetitionCard, 'closesAt'>, now: Date): number {
  const day = (date: Date) => Date.parse(`${shanghaiDay(date)}T00:00:00Z`);
  return Math.round((day(competition.closesAt ?? now) - day(now)) / 86_400_000);
}

export function countdown(days: number): string {
  return days <= 0 ? '今天' : days === 1 ? '明天' : `${days} 天后`;
}

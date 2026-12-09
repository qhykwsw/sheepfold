import { OSS_NEW_DAYS } from '@sheepfold/domain';
import { yearMonth } from './time';

export function isNewProject(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() < OSS_NEW_DAYS * 86_400_000;
}

export function createdMonth(createdAt: Date): string {
  return yearMonth(createdAt);
}

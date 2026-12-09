'use server';

import {
  rollbackSourceConfig,
  setCompetitionHidden,
  setPcPartModelHidden,
  setPcPartPlatformState,
  setSourceEnabled,
  setSourceTier,
} from '@sheepfold/db';
import { PC_PART_PLATFORMS, SourceTier, type PcPartPlatform } from '@sheepfold/domain';
import { enqueueAgentTask, enqueueFetch } from '@sheepfold/queue';
import { revalidatePath } from 'next/cache';
import { getDb, getQueue } from '@/lib/server';

export async function setSourceEnabledAction(sourceId: number, enabled: boolean) {
  await setSourceEnabled(getDb(), sourceId, enabled);
  revalidatePath('/sources');
}

export async function setSourceTierAction(sourceId: number, tier: string) {
  await setSourceTier(getDb(), sourceId, SourceTier.parse(tier));
  revalidatePath('/sources');
}

export async function refetchSourceAction(sourceId: number): Promise<{ queued: boolean }> {
  const jobId = await enqueueFetch(await getQueue(), { sourceId, trigger: 'manual' });
  return { queued: jobId !== null };
}

export async function repairSourceAction(slug: string): Promise<{ queued: boolean }> {
  const jobId = await enqueueAgentTask(await getQueue(), { kind: 'repair_source', slug });
  revalidatePath('/agent');
  return { queued: jobId !== null };
}

export async function reviewEventsAction(): Promise<{ queued: boolean }> {
  const jobId = await enqueueAgentTask(await getQueue(), { kind: 'review_events' });
  revalidatePath('/agent');
  return { queued: jobId !== null };
}

export async function rollbackConfigAction(sourceId: number, configId: number) {
  await rollbackSourceConfig(getDb(), sourceId, configId);
  revalidatePath('/sources');
}

export async function setCompetitionHiddenAction(id: number, hidden: boolean) {
  await setCompetitionHidden(getDb(), id, hidden);
  revalidatePath('/competitions');
}

export async function setPcPartModelHiddenAction(id: number, hidden: boolean) {
  await setPcPartModelHidden(getDb(), id, hidden, hidden ? '在后台隐藏' : null);
  revalidatePath('/pc-parts');
}

export async function resumePcPartPlatformAction(platform: string) {
  if (!(PC_PART_PLATFORMS as readonly string[]).includes(platform)) {
    throw new Error(`没有这个平台：${platform}`);
  }
  await setPcPartPlatformState(getDb(), platform as PcPartPlatform, 'ok', null, new Date());
  revalidatePath('/', 'layout');
}

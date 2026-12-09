import { getDemoSyncHealth, type DemoSyncHealth } from '@sheepfold/db';
import { isDemoSyncScheduled } from '@sheepfold/queue';
import { getDb, getQueue } from './server';

// 演示库的地址只传给了 worker，后台只能看它建没建同步的定时任务
export async function getDemoSyncStatus(now = new Date()): Promise<DemoSyncHealth | null> {
  try {
    if (!(await isDemoSyncScheduled(await getQueue()))) return null;
    return await getDemoSyncHealth(getDb(), now);
  } catch (error) {
    console.error('[demo-sync]', error);
    return null;
  }
}

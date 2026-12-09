import { loadHealth, type Badges } from '@/lib/checks';
import { getDb } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  let badges: Badges = {};
  try {
    badges = (await loadHealth(getDb())).badges;
  } catch (error) {
    console.error('[nav]', error);
  }
  return Response.json({ badges }, { headers: { 'cache-control': 'no-store' } });
}

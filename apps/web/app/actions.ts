'use server';

import { searchEvents, searchItems } from '@sheepfold/db';
import { getDb } from '@/lib/server';

export async function quickSearch(query: string) {
  const q = query.trim().slice(0, 100);
  if (!q) return { events: [], items: [] };
  const db = getDb();
  const [events, items] = await Promise.all([searchEvents(db, q, 5), searchItems(db, q, 6)]);
  return {
    events: events.map((event) => ({ id: event.id, title: event.titleZh })),
    items: items.map((item) => ({
      id: item.id,
      title: item.titleZh ?? item.title,
      source: item.sourceName,
    })),
  };
}

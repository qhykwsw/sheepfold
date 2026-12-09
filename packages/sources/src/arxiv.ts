import type { RawEntry } from './normalize';

export function isArxivFeed(url: string): boolean {
  return /^https?:\/\/(rss|export)\.arxiv\.org\//.test(url);
}

export function normalizeArxiv(entries: RawEntry[]): RawEntry[] {
  return entries.flatMap((entry) => {
    const announce = (entry.summary ?? '').match(/Announce Type:\s*([\w-]+)/)?.[1];
    if (announce?.startsWith('replace')) return [];
    const categories = (entry.raw as { categories?: { name?: string }[] } | null)?.categories ?? [];
    const tags = [
      ...new Set(categories.map((c) => c.name).filter((name): name is string => !!name)),
    ];
    return [{ ...entry, tags }];
  });
}

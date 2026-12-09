import { listFeedItems, type FeedItem } from '@sheepfold/db';
import {
  IMPORTANT_THRESHOLD,
  shanghaiDay,
  SOURCE_TYPE_LABELS,
  type DomainSlug,
} from '@sheepfold/domain';
import { domainNames } from './domains';
import { getDb } from './server';

const FEED_PAGE_SIZE = 40;

export interface FeedEntry {
  id: number;
  at: string;
  day: string;
  title: string;
  original: string | null;
  summary: string | null;
  sourceName: string;
  sourceType: string;
  important: boolean;
  domains: string;
  tags: string[];
}

export interface FeedPage {
  items: FeedEntry[];
  next: string | null;
}

type EntrySource = Pick<
  FeedItem,
  | 'id'
  | 'at'
  | 'title'
  | 'titleZh'
  | 'summaryZh'
  | 'importance'
  | 'itemDomains'
  | 'language'
  | 'tags'
  | 'sourceName'
  | 'sourceType'
>;

export function toFeedEntry(item: EntrySource, names: Record<string, string>): FeedEntry {
  const translated = Boolean(item.language && !item.language.startsWith('zh') && item.titleZh);
  return {
    id: item.id,
    at: item.at.toISOString(),
    day: shanghaiDay(item.at),
    title: item.titleZh ?? item.title,
    original: translated ? item.title : null,
    summary: item.summaryZh,
    sourceName: item.sourceName,
    sourceType: SOURCE_TYPE_LABELS[item.sourceType],
    important: (item.importance ?? 0) >= IMPORTANT_THRESHOLD,
    domains: (item.itemDomains ?? []).map((domain) => names[domain] ?? domain).join(' / '),
    tags: [...item.tags],
  };
}

function parseCursor(value: string | undefined) {
  const match = value?.match(/^(.+)_(\d+)$/);
  if (!match) return undefined;
  const at = new Date(match[1]!);
  return Number.isNaN(at.getTime()) ? undefined : { at, id: Number(match[2]) };
}

export async function loadFeedPage(query: {
  domain?: DomainSlug | undefined;
  all: boolean;
  before?: string | undefined;
}): Promise<FeedPage> {
  const [items, names] = await Promise.all([
    listFeedItems(getDb(), {
      domain: query.domain,
      importantOnly: !query.all,
      before: parseCursor(query.before),
      limit: FEED_PAGE_SIZE,
    }),
    domainNames(),
  ]);
  const last = items.at(-1);
  return {
    items: items.map((item) => toFeedEntry(item, names)),
    next: last && items.length === FEED_PAGE_SIZE ? `${last.at.toISOString()}_${last.id}` : null,
  };
}

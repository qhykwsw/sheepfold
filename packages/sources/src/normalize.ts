import { FetchedItem } from '@sheepfold/domain';
import { load } from 'cheerio';
import { SourceFetchError } from './errors';

export interface RawEntry {
  externalId?: string | undefined;
  url?: string | undefined;
  title?: string | undefined;
  summary?: string | undefined;
  content?: string | undefined;
  author?: string | undefined;
  publishedAt?: Date | null | undefined;
  tags?: string[] | undefined;
  raw: unknown;
}

export function finalize(entries: RawEntry[], baseUrl: string, allowEmpty = false): FetchedItem[] {
  if (entries.length === 0) {
    if (allowEmpty) return [];
    throw new SourceFetchError('empty', '没有抓到任何条目');
  }
  const items: FetchedItem[] = [];
  for (const entry of entries) {
    const url = absoluteUrl(entry.url, baseUrl);
    const title = entry.title ? plainText(entry.title) : '';
    const parsed = FetchedItem.safeParse({
      externalId: entry.externalId?.trim() || url,
      url,
      title,
      summary: blankToNull(entry.summary),
      content: blankToNull(entry.content),
      author: blankToNull(entry.author ? plainText(entry.author) : undefined),
      publishedAt: entry.publishedAt ?? null,
      ...(entry.tags?.length ? { tags: entry.tags } : {}),
      raw: entry.raw,
    });
    if (parsed.success) items.push(parsed.data);
  }
  if (items.length === 0) {
    throw new SourceFetchError('invalid', `抓到 ${entries.length} 个条目，但都缺少标题或有效链接`);
  }
  return items;
}

export function parseDate(value: unknown, format?: 'unix' | 'unix_ms' | 'iso'): Date | null {
  if (value === undefined || value === null || value === '') return null;
  let date: Date;
  if (format === 'unix' || (format === undefined && typeof value === 'number' && value < 1e11)) {
    date = new Date(Number(value) * 1000);
  } else if (format === 'unix_ms' || typeof value === 'number') {
    date = new Date(Number(value));
  } else {
    date = new Date(String(value));
    if (Number.isNaN(date.getTime())) date = chineseDate(String(value));
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

// 只有日期，按 UTC 零点表示
function chineseDate(text: string): Date {
  const match = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (!match) return new Date(Number.NaN);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function absoluteUrl(url: string | undefined, baseUrl: string): string {
  if (!url) return '';
  try {
    return new URL(url.trim(), baseUrl).toString();
  } catch {
    return '';
  }
}

function plainText(value: string): string {
  const text = value.includes('<') ? load(value).text() : value;
  return text.replace(/\s+/g, ' ').trim();
}

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

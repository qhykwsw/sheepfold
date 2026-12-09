import { parseFeed } from 'feedsmith';
import { SourceFetchError } from './errors';
import { parseDate, type RawEntry } from './normalize';

export function parseFeedEntries(body: string): RawEntry[] {
  let parsed: ReturnType<typeof parseFeed>;
  try {
    parsed = parseFeed(body);
  } catch (cause) {
    throw new SourceFetchError('parse', '无法识别为 RSS / Atom / RDF / JSON Feed', { cause });
  }

  switch (parsed.format) {
    case 'rss':
      return (parsed.feed.items ?? []).map((item) => ({
        externalId: item.guid?.value ?? item.link,
        url: item.link ?? (item.guid?.isPermaLink ? item.guid.value : undefined),
        title: item.title,
        summary: item.description,
        content: item.content?.encoded,
        author: item.authors?.[0]?.name ?? item.dc?.creators?.[0],
        publishedAt: parseDate(item.pubDate ?? item.dc?.dates?.[0]),
        raw: item,
      }));
    case 'atom':
      return (parsed.feed.entries ?? []).map((entry) => ({
        externalId: entry.id,
        url: (
          entry.links?.find((link) => !link.rel || link.rel === 'alternate') ?? entry.links?.[0]
        )?.href,
        title: entry.title?.value,
        summary: entry.summary?.value,
        content: entry.content?.value,
        author: entry.authors?.[0]?.name,
        publishedAt: parseDate(entry.published ?? entry.updated),
        raw: entry,
      }));
    case 'rdf':
      return (parsed.feed.items ?? []).map((item) => ({
        externalId: item.rdf?.about ?? item.link,
        url: item.link,
        title: item.title,
        summary: item.description,
        content: item.content?.encoded,
        author: item.dc?.creators?.[0],
        publishedAt: parseDate(item.dc?.dates?.[0]),
        raw: item,
      }));
    case 'json':
      return (parsed.feed.items ?? []).map((item) => ({
        externalId: item.id,
        url: item.url ?? item.external_url,
        title: item.title,
        summary: item.summary,
        content: item.content_html ?? item.content_text,
        author: item.authors?.[0]?.name,
        publishedAt: parseDate(item.date_published),
        raw: item,
      }));
  }
}

import type { HtmlField } from '@sheepfold/domain';
import { load } from 'cheerio';
import { parseDate, type RawEntry } from './normalize';

interface HtmlSpec {
  itemSelector: string;
  fields: {
    title: HtmlField;
    url: HtmlField;
    publishedAt?: HtmlField | undefined;
    summary?: HtmlField | undefined;
    author?: HtmlField | undefined;
  };
}

export function parseHtmlEntries(body: string, spec: HtmlSpec): RawEntry[] {
  const $ = load(body);
  return $(spec.itemSelector)
    .toArray()
    .map((element) => {
      const node = $(element);
      const read = (field: HtmlField | undefined) => {
        if (!field) return undefined;
        const target = field.selector ? node.find(field.selector).first() : node;
        const value = field.attr ? target.attr(field.attr) : target.text();
        return value?.replace(/\s+/g, ' ').trim() || undefined;
      };
      const url = read(spec.fields.url);
      return {
        externalId: url,
        url,
        title: read(spec.fields.title),
        summary: read(spec.fields.summary),
        author: read(spec.fields.author),
        publishedAt: parseDate(read(spec.fields.publishedAt)),
        raw: $.html(element),
      };
    });
}

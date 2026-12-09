import type { JsonField } from '@sheepfold/domain';
import { JSONPath } from 'jsonpath-plus';
import { SourceFetchError } from './errors';
import { parseDate, type RawEntry } from './normalize';

interface JsonSpec {
  itemsPath: string;
  fields: {
    id?: JsonField | undefined;
    title: JsonField;
    url: JsonField;
    publishedAt?: JsonField | undefined;
    summary?: JsonField | undefined;
    author?: JsonField | undefined;
  };
}

export function parseJsonEntries(body: string, spec: JsonSpec): RawEntry[] {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (cause) {
    throw new SourceFetchError('parse', '响应不是合法的 JSON', { cause });
  }
  const items = query(json, spec.itemsPath);
  return items.map((item) => ({
    externalId: text(item, spec.fields.id),
    url: text(item, spec.fields.url),
    title: text(item, spec.fields.title),
    summary: text(item, spec.fields.summary),
    author: text(item, spec.fields.author),
    publishedAt: date(item, spec.fields.publishedAt),
    raw: item,
  }));
}

function query(json: unknown, path: string): unknown[] {
  // jsonpath-plus 的 json 参数类型过窄，这里的输入来自 JSON.parse，形状由配置保证
  return JSONPath({ path, json: json as object, wrap: true }) as unknown[];
}

function pick(item: unknown, field: JsonField | undefined): unknown {
  if (field === undefined) return undefined;
  const path = typeof field === 'string' ? field : field.path;
  return query(item, path)[0];
}

function text(item: unknown, field: JsonField | undefined): string | undefined {
  const value = pick(item, field);
  if (value === undefined || value === null) return undefined;
  const prefix = typeof field === 'object' ? (field.prefix ?? '') : '';
  return `${prefix}${String(value)}`;
}

function date(item: unknown, field: JsonField | undefined): Date | null {
  return parseDate(pick(item, field), typeof field === 'object' ? field.format : undefined);
}

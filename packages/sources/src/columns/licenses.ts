import type { CalendarEntry } from '@sheepfold/domain';
import { load } from 'cheerio';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const LIST_URL = 'https://www.nppa.gov.cn/bsfw/jggs/yxspjg/';

const COLUMNS: Record<string, string> = {
  名称: 'name',
  申报类别: 'category',
  出版单位: 'publisher',
  运营单位: 'operator',
  批复文号: 'approvalNo',
  出版物号: 'isbn',
  批准时间: 'approvedAt',
  变更信息: 'change',
};

const subjectOf = (title: string) =>
  title.includes('进口') ? '进口' : title.includes('变更') ? '变更' : '国产';

export function parseLicenseList(html: string): { title: string; url: string; date: string }[] {
  const $ = load(html);
  return $('ul.m2nrul > li')
    .toArray()
    .flatMap((li) => {
      const link = $(li).find('div.ellipsis a');
      const date = $(li)
        .find('span')
        .text()
        .match(/\d{4}-\d{2}-\d{2}/)?.[0];
      const href = link.attr('href');
      const title = link.text().trim();
      if (!href || !title || !date) return [];
      return [{ title, url: new URL(href, LIST_URL).toString(), date }];
    });
}

export function parseLicenseTable(html: string): Record<string, string>[] {
  const $ = load(html);
  const rows = $('table tr').toArray();
  const header = rows
    .map((row) =>
      $(row)
        .find('td,th')
        .toArray()
        .map((cell) => $(cell).text().trim()),
    )
    .find((cells) => cells.includes('名称'));
  if (!header) throw new SourceFetchError('invalid', '版号明细页里找不到表头');
  return rows.flatMap((row) => {
    const cells = $(row)
      .find('td')
      .toArray()
      .map((cell) => $(cell).text().replace(/\s+/g, ' ').trim());
    // "申报类别"由行内脚本 document.write 出来，值在脚本变量 _sblb 里
    const category = $(row)
      .find('script')
      .text()
      .match(/_sblb\s*=\s*'([^']*)'/)?.[1];
    const categoryIndex = header.indexOf('申报类别');
    if (category !== undefined && categoryIndex >= 0) cells.splice(categoryIndex, 0, category);
    if (cells.length !== header.length || cells.includes('名称')) return [];
    const record: Record<string, string> = {};
    header.forEach((name, index) => {
      const key = COLUMNS[name];
      if (key && cells[index]) record[key] = cells[index]!;
    });
    return record.name ? [record] : [];
  });
}

export async function fetchLicenseBatches(ctx: FetchContext): Promise<CalendarEntry[]> {
  const batches = parseLicenseList(await httpGetText(LIST_URL, ctx));
  if (batches.length === 0) throw new SourceFetchError('empty', '版号公示列表为空');
  const entries: CalendarEntry[] = [];
  for (const batch of batches) {
    const games = parseLicenseTable(await httpGetText(batch.url, ctx));
    entries.push({
      kind: 'license_batch',
      source: 'nppa',
      externalId: batch.url,
      date: batch.date,
      title: batch.title,
      subject: subjectOf(batch.title),
      url: batch.url,
      detail: { count: games.length, games },
    });
  }
  return entries;
}

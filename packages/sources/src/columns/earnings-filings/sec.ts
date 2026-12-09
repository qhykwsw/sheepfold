import type { EarningsFiling, EarningsListing } from '@sheepfold/domain';
import { load } from 'cheerio';
import { fetchSecRelease, listSecFilings, secFilingIndex } from '../../adapters/sec';
import type { FetchContext } from '../../http';

const TEXT_MAX_CHARS = 15_000;
const RESULTS_ITEM = '2.02';
// 外国公司用 6-K 披露所有事情，先按开头的文字滤掉回购、人事这些，省得每份都调一次模型
const RESULTS_HEADLINE =
  /\b(financial|quarter(ly)?|annual|interim|unaudited|fiscal)\b[^.]{0,80}\bresults\b/i;
const HEADLINE_CHARS = 3_000;

export function releaseText(html: string, maxChars: number): string {
  const $ = load(html);
  $('script, style, head').remove();
  for (const row of $('tr').toArray()) {
    const cells = $(row)
      .children('td, th')
      .toArray()
      .map((cell) => $(cell).text().replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    $(row).replaceWith(`<p>${cells.join(' | ').replaceAll('<', '&lt;')}</p>`);
  }
  $('p, div, li, br, h1, h2, h3, h4, h5, h6').after('\n');
  return $.root()
    .text()
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, maxChars);
}

export function looksLikeSecEarnings(
  form: string,
  items: readonly string[],
  text: string,
): boolean {
  if (form === '8-K') return items.includes(RESULTS_ITEM);
  return form === '6-K' && RESULTS_HEADLINE.test(text.slice(0, HEADLINE_CHARS));
}

export async function fetchSecEarnings(
  listing: EarningsListing,
  ctx: FetchContext,
  since: Date,
): Promise<EarningsFiling[]> {
  const { filings } = await listSecFilings(listing.code, ctx);
  const candidates = filings.filter(
    (filing) =>
      filing.acceptedAt !== null &&
      filing.acceptedAt >= since &&
      (filing.form === '6-K' || (filing.form === '8-K' && filing.items.includes(RESULTS_ITEM))),
  );
  const found: EarningsFiling[] = [];
  for (const filing of candidates) {
    const html = await fetchSecRelease(listing.code, filing, ctx);
    if (!html) continue;
    const text = releaseText(html, TEXT_MAX_CHARS);
    if (!looksLikeSecEarnings(filing.form, filing.items, text)) continue;
    found.push({
      market: 'us',
      title: `Form ${filing.form}`,
      url: secFilingIndex(listing.code, filing),
      disclosedAt: filing.acceptedAt!,
      text,
    });
  }
  return found;
}

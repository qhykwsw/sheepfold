import { load } from 'cheerio';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';
import type { RawEntry } from '../normalize';
import type { CodeAdapterResult } from './index';

const BASE_URL = 'https://www.sec.gov';
const MAX_FILINGS = 40;
const INSIDER_FORMS = new Set(['3', '3/A', '4', '4/A', '5', '5/A', '144', '144/A']);
const CONTENT_FORMS = new Set(['6-K', '6-K/A', '8-K', '8-K/A']);
const CONTENT_WINDOW_MS = 48 * 3_600_000;
const CONTENT_MAX_CHARS = 6_000;
const BLOCKS = 'p, div, li, td, h1, h2, h3, h4, h5, h6';

const ITEM_LABELS: Record<string, string> = {
  '1.01': 'Entry into a Material Definitive Agreement',
  '1.02': 'Termination of a Material Definitive Agreement',
  '1.03': 'Bankruptcy or Receivership',
  '1.05': 'Material Cybersecurity Incidents',
  '2.01': 'Completion of Acquisition or Disposition of Assets',
  '2.02': 'Results of Operations and Financial Condition',
  '2.03': 'Creation of a Direct Financial Obligation',
  '2.05': 'Costs Associated with Exit or Disposal Activities',
  '2.06': 'Material Impairments',
  '3.01': 'Notice of Delisting or Failure to Satisfy a Continued Listing Rule',
  '3.02': 'Unregistered Sales of Equity Securities',
  '3.03': 'Material Modification to Rights of Security Holders',
  '4.01': "Changes in Registrant's Certifying Accountant",
  '4.02': 'Non-Reliance on Previously Issued Financial Statements',
  '5.01': 'Changes in Control of Registrant',
  '5.02': 'Departure or Appointment of Directors or Certain Officers',
  '5.03': 'Amendments to Articles of Incorporation or Bylaws',
  '5.07': 'Submission of Matters to a Vote of Security Holders',
  '7.01': 'Regulation FD Disclosure',
  '8.01': 'Other Events',
  '9.01': 'Financial Statements and Exhibits',
};

const Params = z.object({ cik: z.string().regex(/^\d{1,10}$/) });

const Submissions = z.object({
  name: z.string(),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()),
      filingDate: z.array(z.string()),
      reportDate: z.array(z.string()),
      acceptanceDateTime: z.array(z.string()),
      form: z.array(z.string()),
      items: z.array(z.string()),
      primaryDocument: z.array(z.string()),
    }),
  }),
});

export interface SecFiling {
  accession: string;
  form: string;
  filingDate: string;
  reportDate: string;
  acceptedAt: Date | null;
  items: string[];
  primaryDocument: string;
}

// 条目 ID 和链接沿用 EDGAR Atom 的格式，才和已收录的条目对得上
export async function secFilings(
  params: unknown,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<CodeAdapterResult> {
  const { cik } = Params.parse(params);
  const { name, filings: all } = await listSecFilings(cik, ctx, headers);
  const filings = all.filter((filing) => !INSIDER_FORMS.has(filing.form)).slice(0, MAX_FILINGS);
  const now = Date.now();
  const entries: RawEntry[] = [];
  for (const filing of filings) {
    const index = secFilingIndex(cik, filing);
    let content: string | undefined;
    const recent = filing.acceptedAt && now - filing.acceptedAt.getTime() < CONTENT_WINDOW_MS;
    if (CONTENT_FORMS.has(filing.form) && recent) {
      try {
        const html = await fetchSecRelease(cik, filing, ctx, headers);
        content = html === undefined ? undefined : excerpt(html);
      } catch {
        continue;
      }
    }
    entries.push({
      externalId: `urn:tag:sec.gov,2008:accession-number=${filing.accession}`,
      url: index,
      title: `${name} ${filing.form}`,
      summary: describe(filing),
      content,
      publishedAt: filing.acceptedAt,
      raw: filing,
    });
  }
  return { entries, baseUrl: BASE_URL };
}

export async function listSecFilings(
  cik: string,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<{ name: string; filings: SecFiling[] }> {
  const submissions = parseSubmissions(
    await httpGetText(
      `https://data.sec.gov/submissions/CIK${cik.padStart(10, '0')}.json`,
      ctx,
      headers,
    ),
  );
  return { name: submissions.name, filings: toFilings(submissions) };
}

const secFolder = (cik: string, filing: SecFiling) =>
  `${BASE_URL}/Archives/edgar/data/${Number(cik)}/${filing.accession.replaceAll('-', '')}`;

export const secFilingIndex = (cik: string, filing: SecFiling) =>
  `${secFolder(cik, filing)}/${filing.accession}-index.htm`;

function parseSubmissions(body: string): z.infer<typeof Submissions> {
  const parsed = Submissions.safeParse(JSON.parse(body));
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `SEC submissions 返回的结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data;
}

function toFilings(submissions: z.infer<typeof Submissions>): SecFiling[] {
  const recent = submissions.filings.recent;
  const filings = recent.accessionNumber.map((accession, i) => {
    const acceptedAt = new Date(recent.acceptanceDateTime[i] ?? '');
    return {
      accession,
      form: recent.form[i] ?? '',
      filingDate: recent.filingDate[i] ?? '',
      reportDate: recent.reportDate[i] ?? '',
      acceptedAt: Number.isNaN(acceptedAt.getTime()) ? null : acceptedAt,
      items: (recent.items[i] ?? '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean),
      primaryDocument: recent.primaryDocument[i] ?? '',
    };
  });
  return filings.sort((a, b) => (b.acceptedAt?.getTime() ?? 0) - (a.acceptedAt?.getTime() ?? 0));
}

function describe(filing: SecFiling): string {
  const parts = [`Form ${filing.form} filed ${filing.filingDate}`];
  if (filing.reportDate) parts.push(`period of report ${filing.reportDate}`);
  const items = filing.items.map((code) =>
    ITEM_LABELS[code] ? `Item ${code} ${ITEM_LABELS[code]}` : `Item ${code}`,
  );
  return items.length > 0 ? `${parts.join(', ')}. ${items.join('; ')}` : parts.join(', ');
}

export async function fetchSecRelease(
  cik: string,
  filing: SecFiling,
  ctx: FetchContext,
  headers?: Record<string, string>,
): Promise<string | undefined> {
  const $ = load(await httpGetText(secFilingIndex(cik, filing), ctx, headers));
  const exhibit = $('table.tableFile tr')
    .toArray()
    .map((row) =>
      $(row)
        .find('td')
        .toArray()
        .map((cell) => $(cell).text().trim()),
    )
    .find((cells) => /^EX-99/i.test(cells[3] ?? ''))?.[2]
    ?.split(/\s+/)[0];
  const document = exhibit || filing.primaryDocument;
  if (!document) return undefined;
  return httpGetText(`${secFolder(cik, filing)}/${document}`, ctx, headers);
}

function excerpt(html: string): string | undefined {
  const $ = load(html);
  const paragraphs: string[] = [];
  let length = 0;
  for (const element of $(BLOCKS).toArray()) {
    if ($(element).find(BLOCKS).length > 0) continue;
    const text = $(element).text().replace(/\s+/g, ' ').trim();
    if (!text || text === paragraphs.at(-1)) continue;
    paragraphs.push(text);
    length += text.length;
    if (length >= CONTENT_MAX_CHARS) break;
  }
  if (paragraphs.length === 0) return undefined;
  return paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join('\n');
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

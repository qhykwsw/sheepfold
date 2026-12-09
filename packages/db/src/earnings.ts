import {
  earningsListings,
  type EarningsDocument,
  type EarningsFacts,
  type EarningsListing,
} from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from './client';
import { earningsReports, entities, events, items } from './schema';

export async function listEarningsListings(
  db: Database,
  domainSlugs: readonly string[],
): Promise<EarningsListing[]> {
  if (domainSlugs.length === 0) return [];
  const rows = await db
    .select({
      slug: entities.slug,
      name: entities.name,
      accounts: entities.accounts,
      earningsSegment: entities.earningsSegment,
      domain: entities.domain,
    })
    .from(entities)
    .where(and(inArray(entities.domain, [...domainSlugs]), isNull(entities.archivedAt)))
    .orderBy(asc(entities.domain), asc(entities.position));
  return earningsListings(
    rows.map((row) => ({ ...row, earningsSegment: row.earningsSegment ?? undefined })),
  );
}

const figureCount = (facts: Pick<EarningsFacts, 'revenue' | 'netIncome' | 'segmentRevenue'>) =>
  [facts.revenue, facts.netIncome, facts.segmentRevenue].filter(Boolean).length +
  [facts.revenue?.yoy, facts.netIncome?.yoy].filter((yoy) => yoy != null).length;

const contentOf = (facts: EarningsFacts) => ({
  periodLabel: facts.periodLabel,
  currency: facts.currency,
  revenue: facts.revenue?.value ?? null,
  revenueYoy: facts.revenue?.yoy ?? null,
  netIncome: facts.netIncome?.value ?? null,
  netIncomeYoy: facts.netIncome?.yoy ?? null,
  netIncomePrevious: facts.netIncome?.previous ?? null,
  segmentRevenue: facts.segmentRevenue?.value ?? null,
  segmentRevenueYoy: facts.segmentRevenue?.yoy ?? null,
  segmentLabel: facts.segmentRevenue?.label ?? null,
  summaryZh: facts.summaryZh,
  keyPoints: facts.keyPoints,
});

export async function saveEarningsReport(
  db: Database,
  report: {
    company: string;
    companyName: string;
    facts: EarningsFacts;
    document: EarningsDocument;
    disclosedOn: string;
  },
): Promise<'added' | 'merged'> {
  const { company, companyName, facts, document, disclosedOn } = report;
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(earningsReports)
      .where(
        and(eq(earningsReports.company, company), eq(earningsReports.periodEnd, facts.periodEnd)),
      )
      .for('update');
    if (!existing) {
      await tx.insert(earningsReports).values({
        company,
        companyName,
        periodEnd: facts.periodEnd,
        disclosedOn,
        documents: [document],
        ...contentOf(facts),
      });
      return 'added';
    }
    const others = existing.documents.filter((doc) => doc.url !== document.url);
    const stored =
      [existing.revenue, existing.netIncome, existing.segmentRevenue].filter((v) => v !== null)
        .length + [existing.revenueYoy, existing.netIncomeYoy].filter((v) => v !== null).length;
    const better = figureCount(facts) > stored || existing.documents[0]?.url === document.url;
    await tx
      .update(earningsReports)
      .set({
        companyName,
        disclosedOn: disclosedOn < existing.disclosedOn ? disclosedOn : existing.disclosedOn,
        documents: better ? [document, ...others] : [...others, document],
        ...(better ? contentOf(facts) : {}),
      })
      .where(eq(earningsReports.id, existing.id));
    return 'merged';
  });
}

export async function listEarningsDocumentUrls(
  db: Database,
  company: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ documents: earningsReports.documents })
    .from(earningsReports)
    .where(eq(earningsReports.company, company));
  return new Set(rows.flatMap((row) => row.documents.map((doc) => doc.url)));
}

const card = {
  id: earningsReports.id,
  company: earningsReports.company,
  companyName: earningsReports.companyName,
  periodEnd: earningsReports.periodEnd,
  periodLabel: earningsReports.periodLabel,
  disclosedOn: earningsReports.disclosedOn,
  currency: earningsReports.currency,
  revenue: earningsReports.revenue,
  revenueYoy: earningsReports.revenueYoy,
  netIncome: earningsReports.netIncome,
  netIncomeYoy: earningsReports.netIncomeYoy,
  netIncomePrevious: earningsReports.netIncomePrevious,
  summaryZh: earningsReports.summaryZh,
  documents: earningsReports.documents,
};

export async function listEarningsReports(
  db: Database,
  since: string,
  domainSlugs: readonly string[],
  limit = 500,
) {
  if (domainSlugs.length === 0) return [];
  return db
    .select({ ...card, domain: entities.domain })
    .from(earningsReports)
    .innerJoin(entities, eq(entities.slug, earningsReports.company))
    .where(and(gte(earningsReports.disclosedOn, since), inArray(entities.domain, [...domainSlugs])))
    .orderBy(desc(earningsReports.disclosedOn), desc(earningsReports.id))
    .limit(limit);
}

export type EarningsReportCard = Awaited<ReturnType<typeof listEarningsReports>>[number];

export async function getEarningsReport(db: Database, id: number) {
  const [report] = await db.select().from(earningsReports).where(eq(earningsReports.id, id));
  if (!report) return null;
  const urls = report.documents.map((doc) => doc.url);
  const related =
    urls.length > 0
      ? await db
          .selectDistinctOn([events.id], {
            id: events.id,
            title: events.titleZh,
            itemCount: sql<number>`(select count(*)::int from ${items} i where i.event_id = ${events.id})`,
          })
          .from(items)
          .innerJoin(events, eq(events.id, items.eventId))
          .where(inArray(items.url, urls))
      : [];
  return { report, events: related };
}

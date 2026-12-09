import {
  canonicalCompetitionUrl,
  COLUMN_DOMAINS,
  COMPETITION_AGENT_SOURCE,
  COMPETITION_CLUE_PATTERN,
  competitionClosesAt,
  type Competition,
} from '@sheepfold/domain';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import { competitions, items, sources } from './schema';

function contentOf(competition: Competition) {
  return {
    name: competition.name,
    kind: competition.kind,
    organizer: competition.organizer,
    platform: competition.platform,
    url: competition.url,
    topics: competition.topics,
    summaryZh: competition.summaryZh,
    prize: competition.prize,
    prizeUsd: competition.prizeUsd,
    startsAt: competition.startsAt,
    registrationDeadline: competition.registrationDeadline,
    submissionDeadline: competition.submissionDeadline,
    closesAt: competitionClosesAt(competition),
    restrictions: competition.restrictions,
    needsReview: competition.needsReview,
  };
}

export async function saveCompetitions(
  db: Database,
  list: Competition[],
  now: Date,
  verified: boolean,
): Promise<{ added: number; updated: number }> {
  if (list.length === 0) return { added: 0, updated: 0 };
  return db.transaction(async (tx) => {
    let added = 0;
    for (const competition of list) {
      const content = contentOf(competition);
      const stamp = { lastSeenAt: now, ...(verified ? { verifiedAt: now } : {}) };
      const [row] = await tx
        .insert(competitions)
        .values({
          source: competition.source,
          externalId: competition.externalId,
          ...content,
          firstSeenAt: now,
          ...stamp,
        })
        .onConflictDoUpdate({
          target: [competitions.source, competitions.externalId],
          set: { ...content, ...stamp },
        })
        .returning({ inserted: sql<boolean>`xmax = 0` });
      if (row?.inserted) added += 1;
    }
    return { added, updated: list.length - added };
  });
}

const card = {
  id: competitions.id,
  source: competitions.source,
  name: competitions.name,
  kind: competitions.kind,
  organizer: competitions.organizer,
  platform: competitions.platform,
  url: competitions.url,
  topics: competitions.topics,
  summaryZh: competitions.summaryZh,
  prize: competitions.prize,
  prizeUsd: competitions.prizeUsd,
  startsAt: competitions.startsAt,
  registrationDeadline: competitions.registrationDeadline,
  submissionDeadline: competitions.submissionDeadline,
  closesAt: competitions.closesAt,
  restrictions: competitions.restrictions,
  needsReview: competitions.needsReview,
  hidden: competitions.hidden,
  firstSeenAt: competitions.firstSeenAt,
  verifiedAt: competitions.verifiedAt,
};

export async function listOpenCompetitions(db: Database, now: Date, includeHidden = false) {
  return db
    .select(card)
    .from(competitions)
    .where(
      and(
        gt(competitions.closesAt, now),
        includeHidden ? undefined : eq(competitions.hidden, false),
      ),
    )
    .orderBy(asc(competitions.closesAt), asc(competitions.id));
}

export type CompetitionCard = Awaited<ReturnType<typeof listOpenCompetitions>>[number];

export async function getCompetition(db: Database, id: number) {
  const [row] = await db.select(card).from(competitions).where(eq(competitions.id, id));
  return row;
}

/** 已截止和已隐藏的也算，免得把它们又收录一遍 */
export async function findSimilarCompetitions(db: Database, url: string, name: string) {
  const canonical = canonicalCompetitionUrl(url);
  return db
    .select({
      id: competitions.id,
      source: competitions.source,
      name: competitions.name,
      url: competitions.url,
      hidden: competitions.hidden,
      closesAt: competitions.closesAt,
    })
    .from(competitions)
    .where(
      or(
        inArray(competitions.url, [url, canonical]),
        eq(competitions.externalId, canonical),
        sql`lower(${competitions.name}) = lower(${name})`,
      ),
    );
}

export async function listCompetitionsToVerify(
  db: Database,
  now: Date,
  days: number,
  limit: number,
) {
  const before = new Date(now.getTime() - days * 86_400_000);
  return db
    .select(card)
    .from(competitions)
    .where(
      and(
        eq(competitions.source, COMPETITION_AGENT_SOURCE),
        eq(competitions.hidden, false),
        gt(competitions.closesAt, now),
        or(isNull(competitions.verifiedAt), lt(competitions.verifiedAt, before)),
      ),
    )
    .orderBy(sql`${competitions.verifiedAt} asc nulls first`, asc(competitions.id))
    .limit(limit);
}

export async function rekeyCompetition(db: Database, id: number, externalId: string) {
  await db
    .update(competitions)
    .set({ externalId })
    .where(and(eq(competitions.id, id), eq(competitions.source, COMPETITION_AGENT_SOURCE)));
}

export async function setCompetitionHidden(
  db: Database,
  id: number,
  hidden: boolean,
): Promise<boolean> {
  const rows = await db
    .update(competitions)
    .set({ hidden })
    .where(eq(competitions.id, id))
    .returning({ id: competitions.id });
  return rows.length > 0;
}

export async function findCompetitionClues(db: Database, since: Date, limit: number) {
  const at = sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`;
  const text = sql`concat_ws(' ', ${items.title}, ${items.titleZh}, ${items.summaryZh})`;
  return db
    .select({
      id: items.id,
      title: sql<string>`coalesce(${items.titleZh}, ${items.title})`,
      summary: items.summaryZh,
      url: items.url,
      sourceName: sources.name,
      at: at.mapWith(items.discoveredAt),
    })
    .from(items)
    .innerJoin(sources, eq(sources.id, items.sourceId))
    .where(
      and(
        eq(items.stage, 'done'),
        gte(at, since),
        ne(sources.type, 'research'),
        sql`${COLUMN_DOMAINS.competitions} = any(${items.itemDomains})`,
        sql`${text} ~* ${COMPETITION_CLUE_PATTERN}`,
      ),
    )
    .orderBy(desc(at))
    .limit(limit);
}

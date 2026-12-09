import {
  dayRange,
  PC_PART_BOARD_DAYS,
  PC_PART_DETAIL_DAYS,
  PC_PART_LISTINGS_PER_PLATFORM,
  PC_PART_MODEL_LIMIT,
  PC_PART_PLATFORM_LABELS,
  PC_PART_PLATFORMS,
  PC_PART_STALE_DAYS,
  pcPartChange,
  pcPartListingUrl,
  pcPartNameKey,
  shanghaiDay,
  shiftDay,
  type PcPartCategory,
  type PcPartDayPrice,
  type PcPartListingRef,
  type PcPartListingStatus,
  type PcPartModelInput,
  type PcPartModelStatus,
  type PcPartPlatform,
  type PcPartPlatformState,
  type PcPartPricePoint,
  type PcPartRequestKind,
  type PcPartRequestStatus,
  type PcPartTier,
} from '@sheepfold/domain';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from './client';
import {
  items,
  pcPartListings,
  pcPartModels,
  pcPartPlatformStates,
  pcPartPrices,
  pcPartRequests,
  sources,
} from './schema';

export type PcPartResult<T> = { ok: true; value: T } | { ok: false; reason: string };

function perPlatform<T>(init: () => T): Record<PcPartPlatform, T> {
  return Object.fromEntries(PC_PART_PLATFORMS.map((platform) => [platform, init()])) as Record<
    PcPartPlatform,
    T
  >;
}

export interface PcPartModelRow {
  id: number;
  category: PcPartCategory;
  name: string;
  tier: PcPartTier;
  aliases: string[];
  releasedOn: string | null;
  status: PcPartModelStatus;
  hidden: boolean;
  note: string | null;
  createdAt: Date;
  retiredAt: Date | null;
}

export interface PcPartModelSummary extends PcPartModelRow {
  listings: Record<PcPartPlatform, number>;
  lastPricedOn: string | null;
}

const modelColumns = {
  id: pcPartModels.id,
  category: pcPartModels.category,
  name: pcPartModels.name,
  tier: pcPartModels.tier,
  aliases: pcPartModels.aliases,
  releasedOn: pcPartModels.releasedOn,
  status: pcPartModels.status,
  hidden: pcPartModels.hidden,
  note: pcPartModels.note,
  createdAt: pcPartModels.createdAt,
  retiredAt: pcPartModels.retiredAt,
};

export async function listPcPartModels(
  db: Database,
  options: { includeHidden?: boolean } = {},
): Promise<PcPartModelSummary[]> {
  const models = await db
    .select(modelColumns)
    .from(pcPartModels)
    .where(options.includeHidden ? undefined : eq(pcPartModels.hidden, false))
    .orderBy(asc(pcPartModels.category), asc(pcPartModels.tier), asc(pcPartModels.name));
  if (models.length === 0) return [];
  const ids = models.map((model) => model.id);
  const listingCounts = await db
    .select({ modelId: pcPartListings.modelId, platform: pcPartListings.platform, n: count() })
    .from(pcPartListings)
    .where(and(inArray(pcPartListings.modelId, ids), eq(pcPartListings.status, 'active')))
    .groupBy(pcPartListings.modelId, pcPartListings.platform);
  const priced = await db
    .select({
      modelId: pcPartListings.modelId,
      day: sql<string>`max(${pcPartPrices.day})::text`,
    })
    .from(pcPartPrices)
    .innerJoin(pcPartListings, eq(pcPartListings.id, pcPartPrices.listingId))
    .where(and(inArray(pcPartListings.modelId, ids), eq(pcPartPrices.inStock, true)))
    .groupBy(pcPartListings.modelId);
  const lastPriced = new Map(priced.map((row) => [row.modelId, row.day]));
  return models.map((model) => {
    const listings = perPlatform(() => 0);
    for (const row of listingCounts) {
      if (row.modelId === model.id) listings[row.platform] = row.n;
    }
    return { ...model, listings, lastPricedOn: lastPriced.get(model.id) ?? null };
  });
}

export async function getPcPartModel(db: Database, id: number): Promise<PcPartModelRow | null> {
  const [row] = await db.select(modelColumns).from(pcPartModels).where(eq(pcPartModels.id, id));
  return row ?? null;
}

export async function addPcPartModel(
  db: Database,
  input: PcPartModelInput,
  note: string,
): Promise<PcPartResult<PcPartModelRow>> {
  const nameKey = pcPartNameKey(input.name);
  const [existing] = await db
    .select(modelColumns)
    .from(pcPartModels)
    .where(eq(pcPartModels.nameKey, nameKey));
  if (existing) {
    if (existing.hidden) return { ok: false, reason: `「${existing.name}」在后台隐藏了，不再收录` };
    return {
      ok: false,
      reason: `已有这个型号：#${existing.id}「${existing.name}」（${existing.status === 'active' ? '在采' : '已停采'}）`,
    };
  }
  const [{ active = 0 } = {}] = await db
    .select({ active: count() })
    .from(pcPartModels)
    .where(and(eq(pcPartModels.status, 'active'), eq(pcPartModels.hidden, false)));
  if (active >= PC_PART_MODEL_LIMIT) {
    return {
      ok: false,
      reason: `在采的型号已经有 ${active} 个，到上限 ${PC_PART_MODEL_LIMIT} 了，先停采一个过时的`,
    };
  }
  const [row] = await db
    .insert(pcPartModels)
    .values({
      category: input.category,
      name: input.name,
      nameKey,
      tier: input.tier,
      aliases: input.aliases,
      releasedOn: input.releasedOn,
      note,
    })
    .returning(modelColumns);
  return { ok: true, value: row! };
}

export async function retirePcPartModel(
  db: Database,
  id: number,
  note: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(pcPartModels)
    .set({ status: 'retired', retiredAt: now, note })
    .where(and(eq(pcPartModels.id, id), eq(pcPartModels.status, 'active')))
    .returning({ id: pcPartModels.id });
  return rows.length > 0;
}

export async function setPcPartModelHidden(
  db: Database,
  id: number,
  hidden: boolean,
  note: string | null,
): Promise<boolean> {
  const rows = await db
    .update(pcPartModels)
    .set({ hidden, ...(note ? { note } : {}) })
    .where(eq(pcPartModels.id, id))
    .returning({ id: pcPartModels.id });
  return rows.length > 0;
}

export interface PcPartListingRow {
  id: number;
  modelId: number;
  platform: PcPartPlatform;
  itemId: string;
  url: string;
  title: string;
  shop: string;
  status: PcPartListingStatus;
  removedReason: string | null;
  checkedAt: Date | null;
  followedAt: Date | null;
  createdAt: Date;
}

const listingColumns = {
  id: pcPartListings.id,
  modelId: pcPartListings.modelId,
  platform: pcPartListings.platform,
  itemId: pcPartListings.itemId,
  url: pcPartListings.url,
  title: pcPartListings.title,
  shop: pcPartListings.shop,
  status: pcPartListings.status,
  removedReason: pcPartListings.removedReason,
  checkedAt: pcPartListings.checkedAt,
  followedAt: pcPartListings.followedAt,
  createdAt: pcPartListings.createdAt,
};

export async function listPcPartListings(
  db: Database,
  modelId: number,
): Promise<PcPartListingRow[]> {
  const rows = await db
    .select(listingColumns)
    .from(pcPartListings)
    .where(eq(pcPartListings.modelId, modelId))
    .orderBy(asc(pcPartListings.platform), asc(pcPartListings.status), asc(pcPartListings.id));
  return rows;
}

export async function getPcPartListing(db: Database, id: number): Promise<PcPartListingRow | null> {
  const [row] = await db
    .select(listingColumns)
    .from(pcPartListings)
    .where(eq(pcPartListings.id, id));
  return row ?? null;
}

export async function findPcPartListing(
  db: Database,
  ref: PcPartListingRef,
): Promise<PcPartListingRow | null> {
  const [row] = await db
    .select(listingColumns)
    .from(pcPartListings)
    .where(and(eq(pcPartListings.platform, ref.platform), eq(pcPartListings.itemId, ref.itemId)));
  return row ?? null;
}

export async function addPcPartListing(
  db: Database,
  input: { modelId: number; ref: PcPartListingRef; url: string; title: string; shop: string },
): Promise<PcPartResult<PcPartListingRow>> {
  const existing = await findPcPartListing(db, input.ref);
  if (existing?.status === 'active') {
    return { ok: false, reason: `已经在跟这款商品：#${existing.id}（型号 #${existing.modelId}）` };
  }
  const [{ n = 0 } = {}] = await db
    .select({ n: count() })
    .from(pcPartListings)
    .where(
      and(
        eq(pcPartListings.modelId, input.modelId),
        eq(pcPartListings.platform, input.ref.platform),
        eq(pcPartListings.status, 'active'),
      ),
    );
  if (n >= PC_PART_LISTINGS_PER_PLATFORM) {
    return {
      ok: false,
      reason: `这个型号在${PC_PART_PLATFORM_LABELS[input.ref.platform]}已经跟了 ${n} 款，上限 ${PC_PART_LISTINGS_PER_PLATFORM} 款；要换就先 untrack 一款`,
    };
  }
  const values = {
    modelId: input.modelId,
    url: input.url,
    title: input.title,
    shop: input.shop,
    status: 'active' as const,
    removedReason: null,
    removedAt: null,
  };
  const [row] = existing
    ? await db
        .update(pcPartListings)
        .set(values)
        .where(eq(pcPartListings.id, existing.id))
        .returning(listingColumns)
    : await db
        .insert(pcPartListings)
        .values({ ...values, platform: input.ref.platform, itemId: input.ref.itemId })
        .returning(listingColumns);
  return { ok: true, value: row! };
}

export async function removePcPartListing(
  db: Database,
  id: number,
  reason: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(pcPartListings)
    .set({ status: 'removed', removedReason: reason, removedAt: now })
    .where(and(eq(pcPartListings.id, id), eq(pcPartListings.status, 'active')))
    .returning({ id: pcPartListings.id });
  return rows.length > 0;
}

function dueToday(platform: PcPartPlatform, now: Date) {
  const { from } = dayRange(shanghaiDay(now));
  return and(
    eq(pcPartListings.platform, platform),
    eq(pcPartListings.status, 'active'),
    eq(pcPartModels.status, 'active'),
    eq(pcPartModels.hidden, false),
    or(isNull(pcPartListings.checkedAt), lt(pcPartListings.checkedAt, from)),
  );
}

export async function duePcPartListings(
  db: Database,
  platform: PcPartPlatform,
  now: Date,
  limit: number,
): Promise<PcPartListingRow[]> {
  if (limit <= 0) return [];
  return db
    .select(listingColumns)
    .from(pcPartListings)
    .innerJoin(pcPartModels, eq(pcPartModels.id, pcPartListings.modelId))
    .where(dueToday(platform, now))
    .orderBy(sql`${pcPartListings.checkedAt} asc nulls first`, asc(pcPartListings.id))
    .limit(limit);
}

export async function countPcPartPagesDue(
  db: Database,
  platform: PcPartPlatform,
  now: Date,
): Promise<number> {
  const [row] = await db
    .select({ pages: count() })
    .from(pcPartListings)
    .innerJoin(pcPartModels, eq(pcPartModels.id, pcPartListings.modelId))
    .where(dueToday(platform, now));
  return row?.pages ?? 0;
}

export async function savePcPartPrices(
  db: Database,
  listingId: number,
  points: PcPartPricePoint[],
): Promise<void> {
  if (points.length === 0) return;
  await db
    .insert(pcPartPrices)
    .values(points.map((point) => ({ listingId, ...point })))
    .onConflictDoUpdate({
      target: [pcPartPrices.listingId, pcPartPrices.day],
      set: {
        price: sql`excluded.price`,
        finalPrice: sql`excluded.final_price`,
        promo: sql`excluded.promo`,
        inStock: sql`excluded.in_stock`,
      },
      setWhere: sql`(${pcPartPrices.price}, ${pcPartPrices.finalPrice}, ${pcPartPrices.promo}, ${pcPartPrices.inStock}) is distinct from (excluded.price, excluded.final_price, excluded.promo, excluded.in_stock)`,
    });
}

export async function markPcPartListingChecked(
  db: Database,
  listingId: number,
  now: Date,
  seen: { title?: string; shop?: string } = {},
): Promise<void> {
  await db
    .update(pcPartListings)
    .set({
      checkedAt: now,
      ...(seen.title ? { title: seen.title } : {}),
      ...(seen.shop ? { shop: seen.shop } : {}),
    })
    .where(eq(pcPartListings.id, listingId));
}

export async function markPcPartListingFollowed(
  db: Database,
  listingId: number,
  now: Date,
): Promise<void> {
  await db.update(pcPartListings).set({ followedAt: now }).where(eq(pcPartListings.id, listingId));
}

export async function relinkPcPartListing(
  db: Database,
  listingId: number,
  ref: PcPartListingRef,
): Promise<PcPartResult<PcPartListingRow>> {
  const existing = await findPcPartListing(db, ref);
  if (existing) {
    return { ok: false, reason: `跳到的商品已经有记录：#${existing.id}（${existing.status}）` };
  }
  const [row] = await db
    .update(pcPartListings)
    // 新的 sku 不在关注列表里，要重新加关注
    .set({ itemId: ref.itemId, url: pcPartListingUrl(ref), followedAt: null })
    .where(eq(pcPartListings.id, listingId))
    .returning(listingColumns);
  return row ? { ok: true, value: row } : { ok: false, reason: `没有商品 #${listingId}` };
}

export async function listPcPartModelsWithoutListing(
  db: Database,
  platform: PcPartPlatform,
): Promise<PcPartModelRow[]> {
  return db
    .select(modelColumns)
    .from(pcPartModels)
    .where(
      and(
        eq(pcPartModels.status, 'active'),
        eq(pcPartModels.hidden, false),
        sql`not exists (select 1 from ${pcPartListings} where ${pcPartListings.modelId} = ${pcPartModels.id} and ${pcPartListings.platform} = ${platform} and ${pcPartListings.status} = 'active')`,
      ),
    )
    .orderBy(asc(pcPartModels.category), asc(pcPartModels.tier), asc(pcPartModels.name));
}

export interface PcPartPlatformStatus {
  platform: PcPartPlatform;
  state: PcPartPlatformState;
  message: string | null;
  since: Date | null;
  attemptedAt: Date | null;
  lastSuccessAt: Date | null;
  sessionStartedAt: Date | null;
  sessionUntil: Date | null;
  pagesToday: number;
  failures: number;
  blockedAt: Date | null;
  seen: boolean;
}

export async function getPcPartPlatformStatuses(
  db: Database,
  now: Date,
): Promise<PcPartPlatformStatus[]> {
  const rows = await db.select().from(pcPartPlatformStates);
  const today = shanghaiDay(now);
  return PC_PART_PLATFORMS.map((platform) => {
    const row = rows.find((r) => r.platform === platform);
    return {
      platform,
      state: row?.state ?? 'ok',
      message: row?.message ?? null,
      since: row?.since ?? null,
      attemptedAt: row?.attemptedAt ?? null,
      lastSuccessAt: row?.lastSuccessAt ?? null,
      sessionStartedAt: row?.sessionStartedAt ?? null,
      // worker 被打断时不会清空，过了最晚的时刻也不算在采集
      sessionUntil: row?.sessionUntil && row.sessionUntil > now ? row.sessionUntil : null,
      pagesToday: row?.pagesDay === today ? row.pages : 0,
      failures: row?.failures ?? 0,
      blockedAt: row?.blockedAt ?? null,
      seen: row !== undefined,
    };
  });
}

export async function setPcPartPlatformState(
  db: Database,
  platform: PcPartPlatform,
  state: PcPartPlatformState,
  message: string | null,
  now: Date,
): Promise<void> {
  const blocked = state === 'blocked' || state === 'paused';
  await db
    .insert(pcPartPlatformStates)
    .values({ platform, state, message, since: now, ...(blocked ? { blockedAt: now } : {}) })
    .onConflictDoUpdate({
      target: pcPartPlatformStates.platform,
      set: {
        state,
        message,
        ...(blocked ? { blockedAt: now } : {}),
        since: sql`case when ${pcPartPlatformStates.state} = ${state} then ${pcPartPlatformStates.since} else ${now.toISOString()}::timestamptz end`,
        ...(state === 'ok' ? { failures: 0 } : {}),
      },
    });
}

export async function notePcPartPageOpened(
  db: Database,
  platform: PcPartPlatform,
  now: Date,
  succeeded: boolean,
): Promise<number> {
  const today = shanghaiDay(now);
  const [row] = await db
    .insert(pcPartPlatformStates)
    .values({
      platform,
      attemptedAt: now,
      pagesDay: today,
      pages: 1,
      failures: succeeded ? 0 : 1,
      ...(succeeded ? { lastSuccessAt: now } : {}),
    })
    .onConflictDoUpdate({
      target: pcPartPlatformStates.platform,
      set: {
        attemptedAt: now,
        pages: sql`case when ${pcPartPlatformStates.pagesDay} = ${today}::date then ${pcPartPlatformStates.pages} + 1 else 1 end`,
        pagesDay: today,
        failures: succeeded ? 0 : sql`${pcPartPlatformStates.failures} + 1`,
        ...(succeeded ? { lastSuccessAt: now } : {}),
      },
    })
    .returning({ failures: pcPartPlatformStates.failures });
  return row?.failures ?? 0;
}

export async function startPcPartSession(
  db: Database,
  platform: PcPartPlatform,
  now: Date,
  until: Date,
): Promise<void> {
  await db
    .insert(pcPartPlatformStates)
    .values({ platform, sessionStartedAt: now, sessionUntil: until })
    .onConflictDoUpdate({
      target: pcPartPlatformStates.platform,
      set: { sessionStartedAt: now, sessionUntil: until },
    });
}

export async function endPcPartSession(db: Database, platform: PcPartPlatform): Promise<void> {
  await db
    .update(pcPartPlatformStates)
    .set({ sessionUntil: null })
    .where(eq(pcPartPlatformStates.platform, platform));
}

export interface PcPartRequestRow {
  id: number;
  platform: PcPartPlatform;
  kind: PcPartRequestKind;
  query: string;
  modelId: number | null;
  note: string | null;
  status: PcPartRequestStatus;
  result: string | null;
  agentRunId: number | null;
  createdAt: Date;
  doneAt: Date | null;
}

const requestColumns = {
  id: pcPartRequests.id,
  platform: pcPartRequests.platform,
  kind: pcPartRequests.kind,
  query: pcPartRequests.query,
  modelId: pcPartRequests.modelId,
  note: pcPartRequests.note,
  status: pcPartRequests.status,
  result: pcPartRequests.result,
  agentRunId: pcPartRequests.agentRunId,
  createdAt: pcPartRequests.createdAt,
  doneAt: pcPartRequests.doneAt,
};

export async function addPcPartRequest(
  db: Database,
  input: {
    platform: PcPartPlatform;
    kind: PcPartRequestKind;
    query: string;
    modelId?: number | null;
    note?: string | null;
    agentRunId?: number | null;
  },
): Promise<PcPartResult<PcPartRequestRow>> {
  const [duplicate] = await db
    .select({ id: pcPartRequests.id })
    .from(pcPartRequests)
    .where(
      and(
        eq(pcPartRequests.status, 'pending'),
        eq(pcPartRequests.platform, input.platform),
        eq(pcPartRequests.kind, input.kind),
        eq(pcPartRequests.query, input.query),
      ),
    );
  if (duplicate) return { ok: false, reason: `同样的请求已经排着了：#${duplicate.id}` };
  const [row] = await db
    .insert(pcPartRequests)
    .values({
      platform: input.platform,
      kind: input.kind,
      query: input.query,
      modelId: input.modelId ?? null,
      note: input.note ?? null,
      agentRunId: input.agentRunId ?? null,
    })
    .returning(requestColumns);
  return { ok: true, value: row! };
}

export async function listPcPartRequests(
  db: Database,
  options: { status?: PcPartRequestStatus; since?: Date; limit?: number } = {},
): Promise<PcPartRequestRow[]> {
  return db
    .select(requestColumns)
    .from(pcPartRequests)
    .where(
      and(
        options.status ? eq(pcPartRequests.status, options.status) : undefined,
        options.since
          ? or(
              gte(pcPartRequests.createdAt, options.since),
              gte(pcPartRequests.doneAt, options.since),
            )
          : undefined,
      ),
    )
    .orderBy(desc(pcPartRequests.id))
    .limit(options.limit ?? 100);
}

export async function pendingPcPartRequests(
  db: Database,
  platform: PcPartPlatform,
  limit: number,
): Promise<PcPartRequestRow[]> {
  if (limit <= 0) return [];
  return db
    .select(requestColumns)
    .from(pcPartRequests)
    .where(and(eq(pcPartRequests.platform, platform), eq(pcPartRequests.status, 'pending')))
    .orderBy(asc(pcPartRequests.id))
    .limit(limit);
}

export async function countPcPartRequests(
  db: Database,
  filter: {
    platform: PcPartPlatform;
    kind?: PcPartRequestKind;
    status?: PcPartRequestStatus;
    since?: Date;
  },
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(pcPartRequests)
    .where(
      and(
        eq(pcPartRequests.platform, filter.platform),
        filter.kind ? eq(pcPartRequests.kind, filter.kind) : undefined,
        filter.status ? eq(pcPartRequests.status, filter.status) : undefined,
        filter.since ? gte(pcPartRequests.createdAt, filter.since) : undefined,
      ),
    );
  return row?.n ?? 0;
}

export async function finishPcPartRequest(
  db: Database,
  id: number,
  status: Exclude<PcPartRequestStatus, 'pending'>,
  result: string,
  now: Date,
): Promise<void> {
  await db
    .update(pcPartRequests)
    .set({ status, result, doneAt: now })
    .where(eq(pcPartRequests.id, id));
}

export interface PcPartPlatformPrice {
  price: number;
  day: string;
}

export interface PcPartBoardRow {
  id: number;
  category: PcPartCategory;
  name: string;
  tier: PcPartTier;
  status: PcPartModelStatus;
  releasedOn: string | null;
  platforms: Record<PcPartPlatform, PcPartPlatformPrice | null>;
  lowest: (PcPartPlatformPrice & { platform: PcPartPlatform }) | null;
  series: PcPartDayPrice[];
  change7: number | null;
  change30: number | null;
  change90: number | null;
}

async function dailyPrices(db: Database, modelIds: number[], since: string) {
  if (modelIds.length === 0) return [];
  return db
    .select({
      modelId: pcPartListings.modelId,
      platform: pcPartListings.platform,
      day: pcPartPrices.day,
      price: sql<number>`min(${pcPartPrices.finalPrice})`.mapWith(Number),
      listPrice: sql<number>`min(${pcPartPrices.price})`.mapWith(Number),
    })
    .from(pcPartPrices)
    .innerJoin(pcPartListings, eq(pcPartListings.id, pcPartPrices.listingId))
    .where(
      and(
        inArray(pcPartListings.modelId, modelIds),
        eq(pcPartPrices.inStock, true),
        gte(pcPartPrices.day, since),
      ),
    )
    .groupBy(pcPartListings.modelId, pcPartListings.platform, pcPartPrices.day)
    .orderBy(asc(pcPartPrices.day));
}

type DailyPrice = Awaited<ReturnType<typeof dailyPrices>>[number];

function summarize(rows: DailyPrice[], today: string) {
  const fresh = shiftDay(today, -PC_PART_STALE_DAYS);
  const platforms = perPlatform<PcPartPlatformPrice | null>(() => null);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    if (row.day >= fresh) {
      const current = platforms[row.platform];
      if (!current || row.day >= current.day)
        platforms[row.platform] = { price: row.price, day: row.day };
    }
    byDay.set(row.day, Math.min(byDay.get(row.day) ?? Infinity, row.price));
  }
  let lowest: PcPartBoardRow['lowest'] = null;
  for (const platform of PC_PART_PLATFORMS) {
    const current = platforms[platform];
    if (current && (!lowest || current.price < lowest.price)) lowest = { ...current, platform };
  }
  const series = [...byDay]
    .map(([day, price]) => ({ day, price }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return {
    platforms,
    lowest,
    series,
    change7: lowest ? pcPartChange(series, 7) : null,
    change30: lowest ? pcPartChange(series, 30) : null,
    change90: lowest ? pcPartChange(series, 90) : null,
  };
}

export async function listPcPartBoard(db: Database, now: Date): Promise<PcPartBoardRow[]> {
  const models = await db
    .select(modelColumns)
    .from(pcPartModels)
    .where(eq(pcPartModels.hidden, false))
    .orderBy(asc(pcPartModels.category), asc(pcPartModels.tier), asc(pcPartModels.name));
  const today = shanghaiDay(now);
  const since = shiftDay(today, -(PC_PART_BOARD_DAYS + PC_PART_STALE_DAYS + 1));
  const prices = await dailyPrices(
    db,
    models.map((model) => model.id),
    since,
  );
  return models.map((model) => {
    const summary = summarize(
      prices.filter((row) => row.modelId === model.id),
      today,
    );
    return {
      id: model.id,
      category: model.category,
      name: model.name,
      tier: model.tier,
      status: model.status,
      releasedOn: model.releasedOn,
      ...summary,
      series: summary.series.filter((point) => point.day > shiftDay(today, -PC_PART_BOARD_DAYS)),
    };
  });
}

export function pcPartMovers(rows: PcPartBoardRow[], limit: number): PcPartBoardRow[] {
  return rows
    .filter((row) => row.status === 'active' && row.change30 !== null && row.lowest)
    .sort((a, b) => Math.abs(b.change30!) - Math.abs(a.change30!))
    .slice(0, limit);
}

export interface PcPartListingDetail extends PcPartListingRow {
  prices: { day: string; price: number; finalPrice: number; inStock: boolean }[];
}

export interface PcPartDetail extends Omit<PcPartBoardRow, 'series'> {
  aliases: string[];
  note: string | null;
  createdAt: Date;
  retiredAt: Date | null;
  platformSeries: Record<PcPartPlatform, PcPartDayPrice[]>;
  series: PcPartDayPrice[];
  listSeries: PcPartDayPrice[];
  listings: PcPartListingDetail[];
}

export async function getPcPartDetail(
  db: Database,
  id: number,
  now: Date,
): Promise<PcPartDetail | null> {
  const model = await getPcPartModel(db, id);
  if (!model || model.hidden) return null;
  const today = shanghaiDay(now);
  const since = shiftDay(today, -PC_PART_DETAIL_DAYS);
  const daily = await dailyPrices(db, [id], since);
  const listings = await listPcPartListings(db, id);
  const prices = listings.length
    ? await db
        .select({
          listingId: pcPartPrices.listingId,
          day: pcPartPrices.day,
          price: pcPartPrices.price,
          finalPrice: pcPartPrices.finalPrice,
          inStock: pcPartPrices.inStock,
        })
        .from(pcPartPrices)
        .where(
          and(
            inArray(
              pcPartPrices.listingId,
              listings.map((listing) => listing.id),
            ),
            gte(pcPartPrices.day, since),
          ),
        )
        .orderBy(asc(pcPartPrices.day))
    : [];
  const platformSeries = perPlatform<PcPartDayPrice[]>(() => []);
  const listByDay = new Map<string, number>();
  for (const row of daily) {
    platformSeries[row.platform].push({ day: row.day, price: row.price });
    listByDay.set(row.day, Math.min(listByDay.get(row.day) ?? Infinity, row.listPrice));
  }
  return {
    id: model.id,
    category: model.category,
    name: model.name,
    tier: model.tier,
    status: model.status,
    releasedOn: model.releasedOn,
    aliases: model.aliases,
    note: model.note,
    createdAt: model.createdAt,
    retiredAt: model.retiredAt,
    ...summarize(daily, today),
    platformSeries,
    listSeries: [...listByDay].map(([day, price]) => ({ day, price })),
    listings: listings
      .filter(
        (listing) => listing.status === 'active' || prices.some((p) => p.listingId === listing.id),
      )
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1))
      .map((listing) => ({
        ...listing,
        prices: prices
          .filter((row) => row.listingId === listing.id)
          .map(({ listingId: _listingId, ...row }) => row),
      })),
  };
}

const PC_PART_CLUE_PATTERN =
  '(RTX ?\\d{4}|RX ?\\d{4}|Radeon|Arc ?B\\d|锐龙|Ryzen|酷睿|Core Ultra|显卡|处理器|内存条|DDR5|DDR4|固态硬盘|SSD|机械硬盘|NAS ?盘|硬盘)';

export async function findPcPartClues(db: Database, since: Date, limit: number) {
  const at = sql<Date>`coalesce(${items.publishedAt}, ${items.discoveredAt})`;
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
        sql`concat_ws(' ', ${items.title}, ${items.titleZh}) ~* ${PC_PART_CLUE_PATTERN}`,
      ),
    )
    .orderBy(desc(at))
    .limit(limit);
}

export async function listRecentPcPartChecks(db: Database, limit: number) {
  return db
    .select({
      id: pcPartListings.id,
      platform: pcPartListings.platform,
      title: pcPartListings.title,
      checkedAt: pcPartListings.checkedAt,
      status: pcPartListings.status,
      removedReason: pcPartListings.removedReason,
      modelName: pcPartModels.name,
    })
    .from(pcPartListings)
    .innerJoin(pcPartModels, eq(pcPartModels.id, pcPartListings.modelId))
    .where(sql`${pcPartListings.checkedAt} is not null`)
    .orderBy(desc(pcPartListings.checkedAt))
    .limit(limit);
}

import {
  gameNameKey,
  STEAM_MAX_REMOVED_RATIO,
  type SteamAppEventKind,
  type SteamCatalogApp,
} from '@sheepfold/domain';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { Database } from './client';
import { steamAppEvents, steamAppHistory, steamApps } from './schema';

export async function findSteamAppsByNameKeys(db: Database, keys: readonly string[]) {
  if (keys.length === 0) return [];
  return db
    .select({
      appId: steamApps.appId,
      name: steamApps.name,
      nameEn: steamApps.nameEn,
      developers: steamApps.developers,
      publishers: steamApps.publishers,
      releasedOn: steamApps.releasedOn,
      comingSoon: steamApps.comingSoon,
      reviewCount: steamApps.reviewCount,
      nameKeys: steamApps.nameKeys,
    })
    .from(steamApps)
    .where(
      and(
        sql`${steamApps.nameKeys} && ${sql.param([...keys])}::text[]`,
        isNull(steamApps.removedOn),
      ),
    );
}

export async function findSteamAppsContainingNameKeys(
  db: Database,
  keys: readonly string[],
  limit: number,
) {
  if (keys.length === 0) return [];
  return db
    .select({
      appId: steamApps.appId,
      name: steamApps.name,
      nameEn: steamApps.nameEn,
      developers: steamApps.developers,
      publishers: steamApps.publishers,
      releasedOn: steamApps.releasedOn,
      comingSoon: steamApps.comingSoon,
      reviewCount: steamApps.reviewCount,
      nameKeys: steamApps.nameKeys,
    })
    .from(steamApps)
    .where(
      and(
        sql`exists (select 1 from unnest(${steamApps.nameKeys}) k, unnest(${sql.param([...keys])}::text[]) q where strpos(k, q) > 0)`,
        isNull(steamApps.removedOn),
      ),
    )
    .orderBy(sql`${steamApps.reviewCount} desc nulls last`)
    .limit(limit);
}

export async function getSteamAppsByIds(db: Database, appIds: readonly number[]) {
  if (appIds.length === 0) return [];
  return db
    .select()
    .from(steamApps)
    .where(inArray(steamApps.appId, [...appIds]));
}

const CATALOG_COLUMNS = {
  appId: steamApps.appId,
  name: steamApps.name,
  nameEn: steamApps.nameEn,
  nameKeys: steamApps.nameKeys,
  developers: steamApps.developers,
  publishers: steamApps.publishers,
  tags: steamApps.tags,
  releasedOn: steamApps.releasedOn,
  releaseText: steamApps.releaseText,
  comingSoon: steamApps.comingSoon,
  earlyAccess: steamApps.earlyAccess,
  reviewCount: steamApps.reviewCount,
  reviewPositive: steamApps.reviewPositive,
  platforms: steamApps.platforms,
  priceCny: steamApps.priceCny,
  priceUsd: steamApps.priceUsd,
  discountPct: steamApps.discountPct,
  cnAvailable: steamApps.cnAvailable,
  demoAppIds: steamApps.demoAppIds,
} satisfies Record<keyof SteamCatalogApp, PgColumn>;

const CATALOG_ENTRIES = Object.entries(CATALOG_COLUMNS) as [keyof SteamCatalogApp, PgColumn][];
/** 列名都来自 schema，可以直接拼进 SQL */
const COLUMN_LIST = sql.raw(CATALOG_ENTRIES.map(([, column]) => column.name).join(', '));
const VALUE_COLUMNS = CATALOG_ENTRIES.map(([, column]) => column.name).filter(
  (name) => name !== steamApps.appId.name,
);
const valueTuple = (prefix: string) =>
  sql.raw(`(${VALUE_COLUMNS.map((name) => `${prefix}.${name}`).join(', ')})`);
const statsTuple = (prefix: string) =>
  sql.raw(
    `(${prefix}.review_count, ${prefix}.review_positive, ${prefix}.price_cny, ${prefix}.discount_pct)`,
  );

const LOAD_BATCH = 5_000;

export interface SteamCatalogSaveResult {
  added: number;
  updated: number;
  removed: number;
  historyRows: number;
  events: number;
  removalSkipped: boolean;
  activeBefore: number;
}

export async function saveSteamCatalog(
  db: Database,
  apps: readonly SteamCatalogApp[],
  day: string,
): Promise<SteamCatalogSaveResult> {
  const unique = [...new Map(apps.map((app) => [app.appId, app])).values()];
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`create temp table steam_catalog_incoming (like ${steamApps} including defaults) on commit drop`,
    );
    const recordset = sql.raw(
      CATALOG_ENTRIES.map(([, column]) => `${column.name} ${column.getSQLType()}`).join(', '),
    );
    for (let start = 0; start < unique.length; start += LOAD_BATCH) {
      const rows = unique
        .slice(start, start + LOAD_BATCH)
        .map((app) =>
          Object.fromEntries(CATALOG_ENTRIES.map(([key, column]) => [column.name, app[key]])),
        );
      await tx.execute(sql`
        insert into steam_catalog_incoming (${COLUMN_LIST}, first_seen_on)
        select ${COLUMN_LIST}, ${day}::date
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(${recordset})
      `);
    }
    await tx.execute(sql`alter table steam_catalog_incoming add primary key (app_id)`);
    await tx.execute(sql`analyze steam_catalog_incoming`);

    const before = await tx.execute<{ total: number; active: number }>(sql`
      select count(*)::int as total, (count(*) filter (where removed_on is null))::int as active
      from ${steamApps}
    `);
    const { total, active } = before.rows[0]!;
    const firstRun = total === 0;

    // 事件要和写库前的状态比，所以先记
    const changeEvents = await tx.execute(sql`
      insert into ${steamAppEvents} (app_id, day, kind, detail)
      select i.app_id, ${day}::date, e.kind, e.detail
      from steam_catalog_incoming i
      left join ${steamApps} s on s.app_id = i.app_id
      cross join lateral (values
        ('added', case when s.removed_on is not null then '重新上架' end,
          (s.app_id is null and not ${firstRun}::boolean) or s.removed_on is not null),
        ('released', i.released_on::text, s.coming_soon and not i.coming_soon),
        ('release_changed',
          concat(coalesce(s.released_on::text, s.release_text, '未定'), ' → ',
            coalesce(i.released_on::text, i.release_text, '未定')),
          s.coming_soon and i.coming_soon
            and (s.released_on, s.release_text) is distinct from (i.released_on, i.release_text)),
        ('early_access_ended', i.released_on::text,
          s.early_access and not i.early_access and not s.coming_soon and not i.coming_soon)
      ) as e(kind, detail, hit)
      where e.hit
      on conflict do nothing
    `);

    const history = await tx.execute(sql`
      insert into ${steamAppHistory} (app_id, day, review_count, review_positive, price_cny, discount_pct)
      select i.app_id, ${day}::date, i.review_count, i.review_positive, i.price_cny, i.discount_pct
      from steam_catalog_incoming i
      left join ${steamApps} s on s.app_id = i.app_id
      where s.app_id is null or ${statsTuple('s')} is distinct from ${statsTuple('i')}
      on conflict (app_id, day) do update set
        review_count = excluded.review_count,
        review_positive = excluded.review_positive,
        price_cny = excluded.price_cny,
        discount_pct = excluded.discount_pct
      where ${statsTuple('steam_app_history')} is distinct from ${statsTuple('excluded')}
    `);

    const written = await tx.execute<{ added: number; updated: number }>(sql`
      with written as (
        insert into ${steamApps} (${COLUMN_LIST}, first_seen_on)
        select ${COLUMN_LIST}, first_seen_on from steam_catalog_incoming
        on conflict (app_id) do update set
          ${sql.raw(VALUE_COLUMNS.map((name) => `${name} = excluded.${name}`).join(', '))},
          removed_on = null
        where ${valueTuple('steam_apps')} is distinct from ${valueTuple('excluded')}
          or steam_apps.removed_on is not null
        returning xmax = 0 as inserted
      )
      select (count(*) filter (where inserted))::int as added,
        (count(*) filter (where not inserted))::int as updated
      from written
    `);
    const { added, updated } = written.rows[0]!;

    // 接口抽风时可能少给一大片，这时不标下架，等下次抓全了再说
    const removalSkipped = unique.length < active * (1 - STEAM_MAX_REMOVED_RATIO);
    let removed = 0;
    let removedEvents = 0;
    if (!removalSkipped) {
      const missing = sql`${steamApps}.removed_on is null and not exists (
        select 1 from steam_catalog_incoming i where i.app_id = ${steamApps}.app_id)`;
      removedEvents =
        (
          await tx.execute(sql`
            insert into ${steamAppEvents} (app_id, day, kind)
            select app_id, ${day}::date, 'removed' from ${steamApps} where ${missing}
            on conflict do nothing
          `)
        ).rowCount ?? 0;
      removed =
        (await tx.execute(sql`update ${steamApps} set removed_on = ${day}::date where ${missing}`))
          .rowCount ?? 0;
    }

    return {
      added,
      updated,
      removed,
      historyRows: history.rowCount ?? 0,
      events: (changeEvents.rowCount ?? 0) + removedEvents,
      removalSkipped,
      activeBefore: active,
    };
  });
}

export const STEAM_SEARCH_SORTS = ['relevance', 'reviews', 'rating', 'newest', 'oldest'] as const;
export type SteamSearchSort = (typeof STEAM_SEARCH_SORTS)[number];

export interface SteamAppSearch {
  query?: string | undefined;
  developer?: string | undefined;
  publisher?: string | undefined;
  tags?: readonly string[] | undefined;
  releasedFrom?: string | undefined;
  releasedTo?: string | undefined;
  comingSoon?: boolean | undefined;
  minReviews?: number | undefined;
  sort?: SteamSearchSort | undefined;
  limit: number;
}

const contains = (column: SQL | PgColumn, text: string) =>
  sql`strpos(lower(${column}), ${text.trim().toLowerCase()}) > 0`;

export async function searchSteamApps(db: Database, search: SteamAppSearch) {
  const conditions: SQL[] = [isNull(steamApps.removedOn)];
  const key = search.query ? gameNameKey(search.query) : '';
  if (search.query?.trim()) {
    const byKey = key
      ? sql`exists (select 1 from unnest(${steamApps.nameKeys}) as k where strpos(k, ${key}) > 0) or `
      : sql``;
    conditions.push(
      sql`(${byKey}${contains(steamApps.name, search.query)} or ${contains(sql`coalesce(${steamApps.nameEn}, '')`, search.query)})`,
    );
  }
  const anyContains = (column: PgColumn, text: string) =>
    sql`exists (select 1 from unnest(${column}) as n where ${contains(sql`n`, text)})`;
  if (search.developer?.trim())
    conditions.push(anyContains(steamApps.developers, search.developer));
  if (search.publisher?.trim())
    conditions.push(anyContains(steamApps.publishers, search.publisher));
  if (search.tags?.length)
    conditions.push(sql`${steamApps.tags} @> ${sql.param([...search.tags])}::text[]`);
  if (search.releasedFrom) conditions.push(gte(steamApps.releasedOn, search.releasedFrom));
  if (search.releasedTo) conditions.push(lte(steamApps.releasedOn, search.releasedTo));
  if (search.comingSoon !== undefined) conditions.push(eq(steamApps.comingSoon, search.comingSoon));
  if (search.minReviews) conditions.push(gte(steamApps.reviewCount, search.minReviews));

  const sort = search.sort ?? (search.query ? 'relevance' : 'reviews');
  const order: SQL[] = {
    relevance: key
      ? [
          sql`case when ${steamApps.nameKeys} @> array[${key}]::text[] then 0
            when exists (select 1 from unnest(${steamApps.nameKeys}) as k where starts_with(k, ${key})) then 1
            else 2 end`,
          desc(steamApps.reviewCount),
        ]
      : [desc(steamApps.reviewCount)],
    reviews: [desc(steamApps.reviewCount)],
    rating: [sql`${steamApps.reviewPositive} desc nulls last`, desc(steamApps.reviewCount)],
    newest: [sql`${steamApps.releasedOn} desc nulls last`, desc(steamApps.reviewCount)],
    oldest: [sql`${steamApps.releasedOn} asc nulls last`, desc(steamApps.reviewCount)],
  }[sort];

  return db
    .select({
      appId: steamApps.appId,
      name: steamApps.name,
      nameEn: steamApps.nameEn,
      developers: steamApps.developers,
      publishers: steamApps.publishers,
      tags: steamApps.tags,
      releasedOn: steamApps.releasedOn,
      releaseText: steamApps.releaseText,
      comingSoon: steamApps.comingSoon,
      earlyAccess: steamApps.earlyAccess,
      reviewCount: steamApps.reviewCount,
      reviewPositive: steamApps.reviewPositive,
      priceCny: steamApps.priceCny,
      priceUsd: steamApps.priceUsd,
      discountPct: steamApps.discountPct,
      cnAvailable: steamApps.cnAvailable,
    })
    .from(steamApps)
    .where(and(...conditions))
    .orderBy(...order, asc(steamApps.appId))
    .limit(search.limit);
}

export async function getSteamAppDetail(db: Database, appId: number, historySince: string) {
  const [direct] = await getSteamAppsByIds(db, [appId]);
  const [app] = direct
    ? [direct]
    : await db
        .select()
        .from(steamApps)
        .where(sql`${steamApps.demoAppIds} @> array[${appId}]::int[]`)
        .limit(1);
  if (!app) return null;
  const [history, events] = await Promise.all([
    db
      .select({
        day: steamAppHistory.day,
        reviewCount: steamAppHistory.reviewCount,
        reviewPositive: steamAppHistory.reviewPositive,
        priceCny: steamAppHistory.priceCny,
        discountPct: steamAppHistory.discountPct,
      })
      .from(steamAppHistory)
      .where(and(eq(steamAppHistory.appId, app.appId), gte(steamAppHistory.day, historySince)))
      .orderBy(asc(steamAppHistory.day)),
    db
      .select({ day: steamAppEvents.day, kind: steamAppEvents.kind, detail: steamAppEvents.detail })
      .from(steamAppEvents)
      .where(eq(steamAppEvents.appId, app.appId))
      .orderBy(desc(steamAppEvents.day)),
  ]);
  return {
    app,
    viaDemo: app.appId !== appId,
    history,
    events: events.map((event) => ({ ...event, kind: event.kind as SteamAppEventKind })),
  };
}

export async function listSteamTags(db: Database) {
  const result = await db.execute<{ tag: string; games: number }>(sql`
    select tag, count(*)::int as games
    from ${steamApps}, unnest(${steamApps.tags}) as tag
    where ${steamApps.removedOn} is null
    group by tag
    order by games desc, tag
  `);
  return result.rows;
}

export async function hasSteamApps(db: Database): Promise<boolean> {
  const [row] = await db.select({ appId: steamApps.appId }).from(steamApps).limit(1);
  return row !== undefined;
}

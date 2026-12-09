import {
  createDb,
  finishDemoSyncRun,
  schema,
  startDemoSyncRun,
  type Database,
  type DbClient as Client,
  type DbPool as Pool,
  type DemoSyncTableCounts,
} from '@sheepfold/db';
import {
  PC_PART_DETAIL_DAYS,
  PC_PART_STALE_DAYS,
  RANKING_COMPARE_DAYS,
  RANKING_SOURCES,
} from '@sheepfold/domain';
import { getTableColumns, getTableName, type Table } from 'drizzle-orm';
import type { Logger } from 'pino';

type KeyType = 'int4' | 'text' | 'date' | 'timestamptz' | 'game_metric';

interface Scope {
  cutoff: string;
  cutoffDay: string;
  fullText: boolean;
}

type Column = string | { name: string; source: (scope: Scope) => string };

interface SyncTable {
  name: string;
  key: readonly { name: string; type: KeyType }[];
  identity?: boolean;
  columns: readonly Column[];
  excluded: readonly string[];
  late?: readonly string[];
  keep?: (scope: Scope) => string;
  bucket: string;
  versionExtra?: { source: (scope: Scope) => string; demo: string };
  batchSize?: number;
}

type ColumnKey<T extends Table> = Extract<keyof T['_']['columns'], string>;

interface SyncTableSpec<T extends Table> {
  table: T;
  key: readonly { column: ColumnKey<T>; type: KeyType }[];
  identity?: boolean;
  columns: readonly (ColumnKey<T> | { column: ColumnKey<T>; source: (scope: Scope) => string })[];
  excluded: readonly ColumnKey<T>[];
  late?: readonly ColumnKey<T>[];
  keep?: (scope: Scope) => string;
  bucket: string;
  versionExtra?: { source: (scope: Scope) => string; demo: string };
  batchSize?: number;
}

function syncTable<T extends Table>(spec: SyncTableSpec<T>): SyncTable {
  const columns = getTableColumns(spec.table);
  const sqlName = (key: ColumnKey<T>) => (columns[key] as { name: string }).name;
  return {
    name: getTableName(spec.table),
    key: spec.key.map(({ column, type }) => ({ name: sqlName(column), type })),
    ...(spec.identity ? { identity: true } : {}),
    columns: spec.columns.map((column) =>
      typeof column === 'string'
        ? sqlName(column)
        : { name: sqlName(column.column), source: column.source },
    ),
    excluded: spec.excluded.map(sqlName),
    ...(spec.late ? { late: spec.late.map(sqlName) } : {}),
    ...(spec.keep ? { keep: spec.keep } : {}),
    bucket: spec.bucket,
    ...(spec.versionExtra ? { versionExtra: spec.versionExtra } : {}),
    ...(spec.batchSize ? { batchSize: spec.batchSize } : {}),
  };
}

const ID = [{ column: 'id', type: 'int4' }] as const;
const BY_ID = 't.id / 512';
const BODY_FLAGS = '(t.body is not null)::int::text || (t.body_zh is not null)::int::text';

const COMPARED_SOURCES = RANKING_SOURCES.flatMap((source) => {
  const days = RANKING_COMPARE_DAYS[source];
  return days === null ? [] : [[source, days] as const];
});

export const LOCAL_ONLY_TABLES: readonly string[] = [
  schema.agentActions,
  schema.agentRuns,
  schema.demoSyncRuns,
  schema.fetchRuns,
  schema.llmCalls,
  schema.ossStarSnapshots,
  schema.pcPartPlatformStates,
  schema.pcPartRequests,
  schema.platformAccounts,
  schema.sourceConfigs,
].map((table) => getTableName(table));

export const SYNC_TABLES: readonly SyncTable[] = [
  syncTable({
    table: schema.domains,
    key: [{ column: 'slug', type: 'text' }],
    columns: [
      'name',
      'description',
      'importanceCriteria',
      'briefLimit',
      'position',
      'archivedAt',
      'createdAt',
    ],
    excluded: [],
    bucket: '0',
  }),
  syncTable({
    table: schema.entities,
    key: [{ column: 'slug', type: 'text' }],
    columns: [
      'domain',
      'name',
      'kind',
      'aliases',
      'tier',
      'accounts',
      'earningsSegment',
      'position',
      'archivedAt',
      'createdAt',
    ],
    excluded: [],
    bucket: '0',
  }),
  syncTable({
    table: schema.sources,
    key: ID,
    identity: true,
    columns: ['slug', 'name', 'type', 'domains', 'tier', 'language', 'intervalMinutes'],
    excluded: [
      'enabled',
      'notes',
      'entitySlug',
      'currentConfigId',
      'health',
      'consecutiveFailures',
      'lastFetchedAt',
      'lastSucceededAt',
      'nextFetchAt',
      'createdAt',
    ],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.events,
    key: ID,
    identity: true,
    columns: [
      'titleZh',
      'summaryZh',
      'domains',
      'importance',
      'bestTier',
      'firstReportedAt',
      'officialAt',
      'itemCount',
      'sourceCount',
      'lastItemAt',
      'buzz',
      'createdAt',
    ],
    excluded: ['buzzUpdatedAt', 'topicsCheckedAt'],
    late: ['firstReportItemId', 'officialItemId'],
    keep: () => 't.id in (select id from demo_keep_events)',
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.items,
    key: ID,
    identity: true,
    columns: [
      'sourceId',
      'externalId',
      'url',
      'title',
      'author',
      'publishedAt',
      'discoveredAt',
      'tags',
      'stage',
      { column: 'body', source: ({ fullText }) => (fullText ? 't.body' : 'null::text') },
      'bodySource',
      'language',
      'titleZh',
      'summaryZh',
      'keyPoints',
      { column: 'bodyZh', source: ({ fullText }) => (fullText ? 't.body_zh' : 'null::text') },
      'itemDomains',
      'importance',
      'importanceReason',
      'eventId',
      'reportAt',
      'isOfficial',
    ],
    excluded: [
      'summary',
      'content',
      'fetchRunId',
      'raw',
      'canonicalKey',
      'stageAttempts',
      'stageError',
      'failedStage',
      'queuedAt',
      'processedAt',
      'embedding',
      'clusteredAt',
    ],
    keep: () => 't.id in (select id from demo_keep_items)',
    bucket: BY_ID,
    // 全文开关变了，条目的更新时间不会变，所以把"有没有正文、有没有译文"也算进去
    versionExtra: { source: ({ fullText }) => (fullText ? BODY_FLAGS : "'00'"), demo: BODY_FLAGS },
    batchSize: 200,
  }),
  syncTable({
    table: schema.dailyBriefs,
    key: [{ column: 'day', type: 'date' }],
    columns: ['intro', 'entries', 'model', 'generatedAt', 'coversUntil', 'final'],
    excluded: [],
    keep: ({ cutoffDay }) => `t.day >= ${cutoffDay}`,
    bucket: '0',
  }),
  syncTable({
    table: schema.topics,
    key: ID,
    identity: true,
    columns: ['name', 'description', 'domains', 'status', 'createdAt'],
    excluded: ['embedding', 'embeddedAt', 'backfilledAt', 'archivedAt'],
    late: ['mergedIntoId'],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.eventTopics,
    key: [
      { column: 'eventId', type: 'int4' },
      { column: 'topicId', type: 'int4' },
    ],
    columns: ['assignedBy'],
    excluded: ['createdAt'],
    keep: () => 't.event_id in (select id from demo_keep_events)',
    bucket: 't.event_id / 512',
  }),
  syncTable({
    table: schema.trendAnalyses,
    key: ID,
    identity: true,
    columns: ['topicId', 'weekStart', 'title', 'content', 'createdAt'],
    excluded: ['agentRunId'],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.modelRankings,
    key: ID,
    identity: true,
    columns: [
      'source',
      'arena',
      'publishDate',
      'rank',
      'modelName',
      'organization',
      'license',
      'rating',
      'ratingLower',
      'ratingUpper',
      'votes',
    ],
    excluded: ['fetchedAt'],
    keep: ({ cutoffDay }) =>
      `(t.publish_date >= ${cutoffDay} or t.publish_date in (
        select m.publish_date from model_rankings m
        where m.source = t.source and m.arena = t.arena
        group by m.publish_date order by m.publish_date desc limit 2)
        ${COMPARED_SOURCES.map(
          ([source, days]) => `or (t.source = '${source}' and t.publish_date = (
            select max(m.publish_date) from model_rankings m
            where m.source = t.source and m.arena = t.arena and m.publish_date <= (
              select max(x.publish_date) from model_rankings x
              where x.source = t.source and x.arena = t.arena) - ${days}))`,
        ).join(' ')})`,
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.llmBenchmarks,
    key: ID,
    identity: true,
    columns: [
      'day',
      'modelId',
      'name',
      'creator',
      'intelligenceIndex',
      'codingIndex',
      'mathIndex',
      'priceBlended',
      'priceInput',
      'priceOutput',
      'outputSpeed',
      'timeToFirstToken',
    ],
    excluded: ['fetchedAt'],
    keep: ({ cutoffDay }) =>
      `(t.day >= ${cutoffDay} or t.day = (select max(day) from llm_benchmarks)
        or t.day = (select max(b.day) from llm_benchmarks b
          where b.day <= (select max(day) from llm_benchmarks) - ${RANKING_COMPARE_DAYS.artificial_analysis ?? 1}))`,
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.competitions,
    key: ID,
    identity: true,
    columns: [
      'source',
      'externalId',
      'name',
      'kind',
      'organizer',
      'platform',
      'url',
      'topics',
      'summaryZh',
      'prize',
      'prizeUsd',
      'startsAt',
      'registrationDeadline',
      'submissionDeadline',
      'closesAt',
      'restrictions',
      'needsReview',
      'hidden',
      'firstSeenAt',
      'verifiedAt',
    ],
    excluded: ['lastSeenAt'],
    keep: ({ cutoff }) => `(not t.hidden and t.closes_at >= ${cutoff})`,
    bucket: BY_ID,
  }),
  syncTable({
    // 财报页要显示最近一年的，不随保留期删
    table: schema.earningsReports,
    key: ID,
    identity: true,
    columns: [
      'company',
      'companyName',
      'periodEnd',
      'periodLabel',
      'disclosedOn',
      'currency',
      'revenue',
      'revenueYoy',
      'netIncome',
      'netIncomeYoy',
      'netIncomePrevious',
      'segmentRevenue',
      'segmentRevenueYoy',
      'segmentLabel',
      'summaryZh',
      'keyPoints',
      'documents',
      'createdAt',
    ],
    excluded: [],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.ossProjects,
    key: ID,
    identity: true,
    columns: [
      'githubId',
      'fullName',
      'description',
      'descriptionZh',
      'homepage',
      'language',
      'topics',
      'category',
      'stars',
      'starsWeekAgo',
      'repoCreatedAt',
      'pushedAt',
      'archived',
      'statsAt',
    ],
    excluded: ['firstSeenAt', 'classifiedAt'],
    keep: () => 't.category is not null',
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.mobileGames,
    key: [{ column: 'appId', type: 'text' }],
    columns: ['name', 'publisher', 'iconUrl', 'url', 'firstSeenAt'],
    excluded: [],
    bucket: '0',
  }),
  syncTable({
    // 收入榜能选过去 12 个月，名次和估算都留够 13 个月，不随保留期删
    table: schema.mobileGameRanks,
    key: [
      { column: 'day', type: 'date' },
      { column: 'appId', type: 'text' },
    ],
    columns: ['rank'],
    excluded: [],
    keep: () => `t.day >= current_date - 400`,
    bucket: `to_char(t.day, 'YYYY-MM')`,
    batchSize: 5000,
  }),
  syncTable({
    table: schema.mobileGameRevenue,
    key: [
      { column: 'day', type: 'date' },
      { column: 'appId', type: 'text' },
    ],
    columns: ['revenue'],
    excluded: [],
    keep: () => `t.day >= current_date - 400`,
    bucket: `to_char(t.day, 'YYYY-MM')`,
    batchSize: 5000,
  }),
  syncTable({
    table: schema.giveaways,
    key: ID,
    identity: true,
    columns: [
      'source',
      'externalId',
      'title',
      'platforms',
      'worth',
      'imageUrl',
      'url',
      'description',
      'startsAt',
      'endsAt',
      'endedAt',
    ],
    excluded: ['firstSeenAt', 'lastSeenAt'],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.calendarEntries,
    key: ID,
    identity: true,
    columns: ['kind', 'source', 'externalId', 'date', 'title', 'subject', 'url', 'detail'],
    excluded: [],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.games,
    key: ID,
    identity: true,
    columns: [
      'steamAppId',
      'demoAppIds',
      'name',
      'nameZh',
      'aliases',
      'developers',
      'publishers',
      'genres',
      'status',
      'releaseDate',
      'releasedOn',
      'imageUrl',
      'imageSource',
      'description',
      'isIdle',
      'kind',
      'majorStudio',
      'judgeReason',
      'blurb',
      'listed',
      'buzz',
      'signals',
      'firstListedAt',
      'lastListedAt',
      'createdAt',
    ],
    excluded: [
      'nameKeys',
      'coverCheckedAt',
      'steamCheckedAt',
      'lastSeenOnSteamAt',
      'followersCheckedAt',
      'blurbAt',
      'evaluatedAt',
    ],
    bucket: BY_ID,
  }),
  syncTable({
    // 每张图约 70 KB，一批少放几行
    table: schema.gameCoverFiles,
    key: [{ column: 'gameId', type: 'int4' }],
    columns: ['contentType', 'data'],
    excluded: [],
    bucket: 't.game_id / 512',
    batchSize: 20,
  }),
  syncTable({
    table: schema.gameSamples,
    key: [
      { column: 'gameId', type: 'int4' },
      { column: 'metric', type: 'game_metric' },
      { column: 'sampledAt', type: 'timestamptz' },
    ],
    columns: ['value'],
    excluded: [],
    keep: ({ cutoff }) => `t.sampled_at >= ${cutoff}`,
    bucket: 'floor(extract(epoch from t.sampled_at) / 3600)::bigint',
    batchSize: 5000,
  }),
  syncTable({
    table: schema.gameMentions,
    key: [
      { column: 'gameId', type: 'int4' },
      { column: 'itemId', type: 'int4' },
    ],
    columns: ['main', 'counted'],
    excluded: ['checkedAt', 'createdAt'],
    keep: () => 't.item_id in (select id from demo_keep_items)',
    bucket: 't.item_id / 512',
  }),
  syncTable({
    table: schema.steamApps,
    key: [{ column: 'appId', type: 'int4' }],
    columns: [
      'name',
      'nameEn',
      'nameKeys',
      'developers',
      'publishers',
      'tags',
      'releasedOn',
      'releaseText',
      'comingSoon',
      'earlyAccess',
      'reviewCount',
      'reviewPositive',
      'platforms',
      'priceCny',
      'priceUsd',
      'discountPct',
      'cnAvailable',
      'demoAppIds',
      'firstSeenOn',
      'removedOn',
    ],
    excluded: [],
    bucket: 't.app_id / 4096',
    batchSize: 2000,
  }),
  syncTable({
    table: schema.steamAppHistory,
    key: [
      { column: 'appId', type: 'int4' },
      { column: 'day', type: 'date' },
    ],
    columns: ['reviewCount', 'reviewPositive', 'priceCny', 'discountPct'],
    excluded: [],
    keep: () => `t.day >= current_date - 183`,
    bucket: 't.day::text',
    batchSize: 5000,
  }),
  syncTable({
    table: schema.steamAppEvents,
    key: [
      { column: 'appId', type: 'int4' },
      { column: 'day', type: 'date' },
      { column: 'kind', type: 'text' },
    ],
    columns: ['detail'],
    excluded: [],
    keep: () => `t.day >= current_date - 183`,
    bucket: 't.day::text',
  }),
  syncTable({
    table: schema.miniGames,
    key: ID,
    identity: true,
    columns: ['name', 'nameKey', 'developer', 'tags', 'iconUrl', 'aiMade', 'firstSeenAt'],
    excluded: [],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.miniGameListings,
    key: [
      { column: 'platform', type: 'text' },
      { column: 'platformId', type: 'text' },
    ],
    columns: [
      'gameId',
      'name',
      'url',
      'developer',
      'releasedOn',
      'detail',
      'firstSeenAt',
      'lastSeenAt',
    ],
    excluded: [],
    bucket: 't.platform',
  }),
  syncTable({
    table: schema.miniGameRanks,
    key: [
      { column: 'day', type: 'date' },
      { column: 'chart', type: 'text' },
      { column: 'platform', type: 'text' },
      { column: 'platformId', type: 'text' },
    ],
    columns: ['rank', 'latestRank', 'seenAt'],
    excluded: [],
    keep: () => `t.day >= current_date - 400`,
    bucket: `to_char(t.day, 'YYYY-MM')`,
  }),
  syncTable({
    table: schema.miniGameSamples,
    key: [
      { column: 'day', type: 'date' },
      { column: 'platform', type: 'text' },
      { column: 'platformId', type: 'text' },
    ],
    columns: ['followers', 'reviews', 'reservations', 'rating'],
    excluded: [],
    keep: () => `t.day >= current_date - 400`,
    bucket: `to_char(t.day, 'YYYY-MM')`,
  }),
  syncTable({
    table: schema.pcPartModels,
    key: ID,
    identity: true,
    columns: [
      'category',
      'name',
      'nameKey',
      'tier',
      'aliases',
      'releasedOn',
      'status',
      'retiredAt',
      'hidden',
      'note',
      'createdAt',
    ],
    excluded: [],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.pcPartListings,
    key: ID,
    identity: true,
    columns: [
      'modelId',
      'platform',
      'itemId',
      'url',
      'title',
      'shop',
      'status',
      'removedReason',
      'checkedAt',
      'createdAt',
    ],
    excluded: ['removedAt', 'followedAt'],
    bucket: BY_ID,
  }),
  syncTable({
    table: schema.pcPartPrices,
    key: [
      { column: 'listingId', type: 'int4' },
      { column: 'day', type: 'date' },
    ],
    columns: ['price', 'finalPrice', 'inStock'],
    excluded: ['promo'],
    keep: () => `t.day >= current_date - ${PC_PART_DETAIL_DAYS + PC_PART_STALE_DAYS + 1}`,
    bucket: `to_char(t.day, 'YYYY-MM')`,
  }),
];

// 和会话的时区、日期格式无关，两边转出的文本才一致，也能原样转回原来的类型
function keyText(type: KeyType, expr: string): string {
  if (type === 'timestamptz') {
    return `to_char(${expr} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  }
  if (type === 'date') return `to_char(${expr}, 'YYYY-MM-DD')`;
  return type === 'text' ? expr : `${expr}::text`;
}

const UPDATED_AT = `to_char(t.updated_at at time zone 'UTC', 'YYYYMMDDHH24MISSUS')`;
const columnName = (column: Column) => (typeof column === 'string' ? column : column.name);
const keyNames = (table: SyncTable) => table.key.map((key) => key.name);
const keyTexts = (table: SyncTable) => table.key.map((key) => keyText(key.type, `t.${key.name}`));
const keyList = (table: SyncTable) =>
  `unnest(${table.key.map((_, i) => `$${i + 1}::text[]`).join(', ')}) as k(${table.key.map((_, i) => `k${i}`).join(', ')})`;
const keyMatch = (table: SyncTable) =>
  table.key.map((key, i) => `t.${key.name} = k.k${i}::${key.type}`).join(' and ');

type Side = 'source' | 'demo';

function version(table: SyncTable, side: Side, scope: Scope): string {
  if (!table.versionExtra) return UPDATED_AT;
  const extra = side === 'source' ? table.versionExtra.source(scope) : table.versionExtra.demo;
  return `${UPDATED_AT} || ${extra}`;
}

function where(table: SyncTable, side: Side, scope: Scope, extra?: string): string {
  const conditions = [side === 'source' ? table.keep?.(scope) : undefined, extra].filter(Boolean);
  return conditions.length > 0 ? `where ${conditions.join(' and ')}` : '';
}

type Key = string[];

interface TablePlan {
  table: SyncTable;
  write: Key[];
  remove: Key[];
}

async function digests(
  client: Client,
  table: SyncTable,
  side: Side,
  scope: Scope,
): Promise<Map<string, string>> {
  const fingerprint = `concat_ws('|', ${[...keyTexts(table), version(table, side, scope)].join(', ')})`;
  const result = await client.query<[string, string]>({
    text: `select (${table.bucket})::text,
        count(*)::text || ':' || sum(hashtextextended(${fingerprint}, 0))::text
      from ${table.name} t ${where(table, side, scope)} group by 1`,
    rowMode: 'array',
  });
  return new Map(result.rows);
}

async function fingerprints(
  client: Client,
  table: SyncTable,
  side: Side,
  scope: Scope,
  buckets: string[],
): Promise<Map<string, { key: Key; version: string }>> {
  const result = await client.query<string[]>({
    text: `select ${[...keyTexts(table), version(table, side, scope)].join(', ')}
      from ${table.name} t ${where(table, side, scope, `(${table.bucket})::text = any($1::text[])`)}`,
    values: [buckets],
    rowMode: 'array',
  });
  const rows = new Map<string, { key: Key; version: string }>();
  for (const row of result.rows) {
    const key = row.slice(0, table.key.length);
    rows.set(key.join('\u001f'), { key, version: row[table.key.length]! });
  }
  return rows;
}

const BUCKETS_PER_QUERY = 64;

async function planTable(
  source: Client,
  demo: Client,
  table: SyncTable,
  scope: Scope,
): Promise<TablePlan> {
  const [ours, theirs] = [
    await digests(source, table, 'source', scope),
    await digests(demo, table, 'demo', scope),
  ];
  const differing = [...new Set([...ours.keys(), ...theirs.keys()])].filter(
    (bucket) => ours.get(bucket) !== theirs.get(bucket),
  );
  const plan: TablePlan = { table, write: [], remove: [] };
  for (let at = 0; at < differing.length; at += BUCKETS_PER_QUERY) {
    const buckets = differing.slice(at, at + BUCKETS_PER_QUERY);
    const wanted = await fingerprints(source, table, 'source', scope, buckets);
    const present = await fingerprints(demo, table, 'demo', scope, buckets);
    for (const [id, row] of wanted) {
      if (present.get(id)?.version !== row.version) plan.write.push(row.key);
    }
    for (const [id, row] of present) {
      if (!wanted.has(id)) plan.remove.push(row.key);
    }
  }
  return plan;
}

function* batches(keys: Key[], size: number): Generator<string[][]> {
  for (let at = 0; at < keys.length; at += size) {
    const batch = keys.slice(at, at + size);
    yield batch[0]!.map((_, column) => batch.map((key) => key[column]!));
  }
}

async function readRows(
  source: Client,
  table: SyncTable,
  select: string[],
  keys: string[][],
): Promise<string> {
  const result = await source.query<[string]>({
    text: `select to_jsonb(r)::text from (
        select ${select.join(', ')} from ${table.name} t join ${keyList(table)} on ${keyMatch(table)}
      ) r`,
    values: keys,
    rowMode: 'array',
  });
  return `[${result.rows.map(([row]) => row).join(',')}]`;
}

async function writeRows(
  source: Client,
  demo: Client,
  table: SyncTable,
  scope: Scope,
  keys: string[][],
): Promise<number> {
  const select = [
    ...keyNames(table).map((name) => `t.${name}`),
    ...table.columns.map((column) =>
      typeof column === 'string' ? `t.${column}` : `${column.source(scope)} as ${column.name}`,
    ),
    't.updated_at',
  ];
  const columns = [...keyNames(table), ...table.columns.map(columnName), 'updated_at'];
  const result = await demo.query(
    `insert into ${table.name} (${columns.join(', ')})
      ${table.identity ? 'overriding system value' : ''}
      select ${columns.join(', ')} from jsonb_populate_recordset(null::${table.name}, $1::jsonb)
      on conflict (${keyNames(table).join(', ')}) do update set
        ${columns
          .slice(table.key.length)
          .map((column) => `${column} = excluded.${column}`)
          .join(', ')}`,
    [await readRows(source, table, select, keys)],
  );
  return result.rowCount ?? 0;
}

async function writeLateColumns(
  source: Client,
  demo: Client,
  table: SyncTable,
  late: readonly string[],
  keys: string[][],
): Promise<void> {
  const select = [...keyNames(table), ...late].map((name) => `t.${name}`);
  await demo.query(
    `update ${table.name} t set ${late.map((column) => `${column} = r.${column}`).join(', ')}
      from jsonb_populate_recordset(null::${table.name}, $1::jsonb) r
      where ${keyNames(table)
        .map((name) => `t.${name} = r.${name}`)
        .join(' and ')}
        and (${late.map((column) => `t.${column}`).join(', ')})
          is distinct from (${late.map((column) => `r.${column}`).join(', ')})`,
    [await readRows(source, table, select, keys)],
  );
}

async function removeRows(demo: Client, table: SyncTable, keys: string[][]): Promise<number> {
  const result = await demo.query(
    `delete from ${table.name} t using ${keyList(table)} where ${keyMatch(table)}`,
    keys,
  );
  return result.rowCount ?? 0;
}

export interface DemoSyncOptions {
  retentionDays: number;
  fullText: boolean;
  now: Date;
  atomicLimit?: number;
  // 重算讨论度不改事件的更新时间，常规同步推不到它
  buzz?: boolean;
}

const ATOMIC_LIMIT = 20_000;
const DEFAULT_BATCH_SIZE = 2000;
// 同一时间只跑一次同步，也用来认出两个地址其实是同一个库
const TRY_SYNC_LOCK = `select pg_try_advisory_xact_lock(hashtext('sheepfold-demo-sync')) as free`;
// 演示库的触发器在这个设置下不改 updated_at，写进去的是运行机上的更新时间
const KEEP_UPDATED_AT = `select set_config('sheepfold.keep_updated_at', 'on', true)`;
const MIGRATIONS = `select count(*)::int as applied, coalesce(max(created_at), 0)::text as latest
  from drizzle.__drizzle_migrations`;

// 同步会删掉演示库里多出来的行，地址配错的话删的就是真数据
async function assertDemoDatabase(source: Client, demo: Client): Promise<void> {
  const ours = await source.query<{ free: boolean }>(TRY_SYNC_LOCK);
  if (!ours.rows[0]!.free) throw new Error('上一次同步还没结束');
  await demo.query('begin');
  try {
    const theirs = await demo.query<{ free: boolean }>(TRY_SYNC_LOCK);
    if (!theirs.rows[0]!.free) {
      throw new Error('DEMO_DATABASE_URL 指向的就是运行机的库，已停止同步');
    }
  } finally {
    await demo.query('rollback');
  }
  type Migrations = { applied: number; latest: string };
  const [applied] = (await source.query<Migrations>(MIGRATIONS)).rows;
  const [mirrored] = await demo.query<Migrations>(MIGRATIONS).then(
    (result) => result.rows,
    (error: unknown) => {
      // 42P01、3F000：演示库还没建表
      if (['42P01', '3F000'].includes((error as { code?: string }).code ?? '')) return [];
      throw error;
    },
  );
  if (mirrored?.applied !== applied!.applied || mirrored.latest !== applied!.latest) {
    throw new Error(
      '演示库的表结构和运行机不一致，先对演示库执行迁移：DATABASE_URL="$DEMO_DATABASE_URL" pnpm db:migrate',
    );
  }
  const foreign = await demo.query<{ found: boolean }>(
    `select exists (select 1 from fetch_runs) or exists (select 1 from source_configs)
      or exists (select 1 from llm_calls) or exists (select 1 from agent_runs) as found`,
  );
  if (foreign.rows[0]!.found) {
    throw new Error('DEMO_DATABASE_URL 指向的库里有抓取记录或信源配置，不是演示库，已停止同步');
  }
}

async function buildKeepSets(source: Client, scope: Scope): Promise<void> {
  await source.query(`create temp table demo_keep_items (id integer primary key) on commit drop`);
  await source.query(`create temp table demo_keep_events (id integer primary key) on commit drop`);
  await source.query(
    `insert into demo_keep_items
      select id from items
      where stage = 'done' and coalesce(published_at, discovered_at) >= ${scope.cutoff}
        and (cardinality(item_domains) > 0 or event_id is not null)`,
  );
  await source.query(
    `insert into demo_keep_events
      select id from events where last_item_at >= ${scope.cutoff}
      union
      select e.id from daily_briefs b
        cross join lateral jsonb_array_elements(b.entries) entry
        join events e on e.id = (entry->>'eventId')::int
      where b.day >= ${scope.cutoffDay}`,
  );
  for (;;) {
    const events = await source.query(
      `insert into demo_keep_events
        select distinct i.event_id from items i join demo_keep_items k on k.id = i.id
        where i.event_id is not null
        on conflict do nothing`,
    );
    const items = await source.query(
      `insert into demo_keep_items
        select ref.id from demo_keep_events k join events e on e.id = k.id
          cross join lateral (values (e.first_report_item_id), (e.official_item_id)) ref(id)
        where ref.id is not null
        on conflict do nothing`,
    );
    if ((events.rowCount ?? 0) + (items.rowCount ?? 0) === 0) break;
  }
  await source.query('analyze demo_keep_items');
  await source.query('analyze demo_keep_events');
}

export async function syncDemo(
  sourcePool: Pool,
  demoPool: Pool,
  options: DemoSyncOptions,
): Promise<DemoSyncTableCounts> {
  if (!(options.retentionDays > 0)) throw new Error('演示库的保留天数要大于 0');
  const cutoff = new Date(options.now.getTime() - options.retentionDays * 86_400_000);
  const cutoffSql = `'${cutoff.toISOString()}'::timestamptz`;
  const scope: Scope = {
    cutoff: cutoffSql,
    cutoffDay: `(${cutoffSql} at time zone 'Asia/Shanghai')::date`,
    fullText: options.fullText,
  };
  const counts: DemoSyncTableCounts = {};
  const count = (table: string, kind: 'written' | 'deleted', rows: number) => {
    if (rows === 0) return;
    counts[table] ??= { written: 0, deleted: 0 };
    counts[table][kind] += rows;
  };

  const source = await sourcePool.connect();
  let demo: Client | undefined;
  let failed = true;
  try {
    demo = await demoPool.connect();
    const target = demo;
    // 运行机这边全程读同一个快照，各表之间的外键才对得上
    await source.query('begin isolation level repeatable read');
    await assertDemoDatabase(source, target);
    await buildKeepSets(source, scope);

    let inTransaction = false;
    const begin = async () => {
      await target.query('begin');
      inTransaction = true;
      await target.query(KEEP_UPDATED_AT);
    };
    const commit = async () => {
      await target.query('commit');
      inTransaction = false;
    };
    try {
      if (!options.fullText) {
        await begin();
        const blanked = await target.query(
          `update items set body = null, body_zh = null
            where body is not null or body_zh is not null`,
        );
        await commit();
        count('items', 'written', blanked.rowCount ?? 0);
      }

      const plans: TablePlan[] = [];
      for (const table of SYNC_TABLES) plans.push(await planTable(source, target, table, scope));
      const changes = plans.reduce((sum, plan) => sum + plan.write.length + plan.remove.length, 0);
      if (changes > 0) {
        const atomic = changes <= (options.atomicLimit ?? ATOMIC_LIMIT);
        const step = async (work: () => Promise<void>) => {
          if (atomic) return work();
          await begin();
          await work();
          await commit();
        };
        if (atomic) await begin();
        // 先删后写：先腾出唯一键，删除从引用别人的表开始
        for (const { table, remove } of [...plans].reverse()) {
          for (const keys of batches(remove, table.batchSize ?? DEFAULT_BATCH_SIZE)) {
            await step(async () =>
              count(table.name, 'deleted', await removeRows(target, table, keys)),
            );
          }
        }
        for (const { table, write } of plans) {
          for (const keys of batches(write, table.batchSize ?? DEFAULT_BATCH_SIZE)) {
            await step(async () =>
              count(table.name, 'written', await writeRows(source, target, table, scope, keys)),
            );
          }
        }
        for (const { table, write } of plans) {
          const late = table.late;
          if (!late) continue;
          for (const keys of batches(write, table.batchSize ?? DEFAULT_BATCH_SIZE)) {
            await step(() => writeLateColumns(source, target, table, late, keys));
          }
        }
        if (atomic) await commit();
      }
      if (options.buzz) {
        await begin();
        const pushed = await pushBuzz(source, target);
        await commit();
        if (pushed > 0) count('events', 'written', pushed);
      }
    } catch (error) {
      if (inTransaction) await target.query('rollback').catch(() => undefined);
      throw error;
    }
    failed = false;
    return counts;
  } finally {
    // 只读的事务，回滚即可；出过错的连接不放回连接池
    await source.query('rollback').catch(() => undefined);
    source.release(failed);
    demo?.release(failed);
  }
}

async function pushBuzz(source: Client, demo: Client): Promise<number> {
  const { rows } = await source.query<{ rows: string }>(
    `select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'buzz', t.buzz)), '[]'::jsonb)::text as rows
      from events t where t.id in (select id from demo_keep_events)`,
  );
  const result = await demo.query(
    `update events t set buzz = r.buzz
      from jsonb_populate_recordset(null::events, $1::jsonb) r
      where t.id = r.id and t.buzz is distinct from r.buzz`,
    [rows[0]!.rows],
  );
  return result.rowCount ?? 0;
}

const BUZZ_PUSH_HOURS = 6;

export interface DemoConfig {
  demoDatabaseUrl: string;
  retentionDays: number;
  fullText: boolean;
}

export function readDemoConfig(env: Record<string, string | undefined>): DemoConfig | null {
  const demoDatabaseUrl = env.DEMO_DATABASE_URL;
  if (!demoDatabaseUrl) return null;
  const retentionDays = Number(env.DEMO_RETENTION_DAYS || 60);
  if (!Number.isInteger(retentionDays) || retentionDays <= 0) {
    throw new Error(`DEMO_RETENTION_DAYS 要是正整数，现在是 ${env.DEMO_RETENTION_DAYS}`);
  }
  return { demoDatabaseUrl, retentionDays, fullText: env.SHEEPFOLD_FULL_TEXT !== '0' };
}

export interface DemoSyncDeps extends DemoConfig {
  db: Database;
  pool: Pool;
  logger: Logger;
  now?: () => Date;
}

// 主机名解析出多个地址又都连不上时，Node 抛的 AggregateError 自己的 message 是空的
function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.message) return error.message;
  const causes = error instanceof AggregateError ? error.errors : [];
  const messages = causes.map((cause) => (cause instanceof Error ? cause.message : String(cause)));
  return [...new Set(messages.filter(Boolean))].join('；') || error.name;
}

export async function runDemoSync(
  deps: DemoSyncDeps,
  trigger: 'schedule' | 'manual',
): Promise<DemoSyncTableCounts> {
  const now = deps.now ?? (() => new Date());
  const startedAt = now();
  const runId = await startDemoSyncRun(deps.db, { trigger, startedAt });
  const demo = createDb(deps.demoDatabaseUrl, {
    max: 1,
    connectionTimeoutMillis: 30_000,
    queryTimeoutMillis: 10 * 60_000,
  });
  try {
    const tables = await syncDemo(deps.pool, demo.pool, {
      retentionDays: deps.retentionDays,
      fullText: deps.fullText,
      now: startedAt,
      buzz: trigger === 'manual' || startedAt.getUTCHours() % BUZZ_PUSH_HOURS === 0,
    });
    await finishDemoSyncRun(deps.db, runId, { status: 'succeeded', finishedAt: now(), tables });
    deps.logger.info({ trigger, tables }, '演示库已同步');
    return tables;
  } catch (error) {
    deps.logger.error({ trigger, err: error }, '演示库同步失败');
    await finishDemoSyncRun(deps.db, runId, {
      status: 'failed',
      finishedAt: now(),
      errorMessage: errorText(error),
    });
    throw error;
  } finally {
    await demo.close().catch(() => undefined);
  }
}

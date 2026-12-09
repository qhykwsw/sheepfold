import {
  AGENT_RUN_STATUSES,
  AGENT_TASK_KINDS,
  BODY_SOURCES,
  CALENDAR_KINDS,
  GAME_IMAGE_SOURCES,
  GAME_KINDS,
  GAME_METRICS,
  GAME_STATUSES,
  PC_PART_CATEGORIES,
  PC_PART_LISTING_STATUSES,
  PC_PART_MODEL_STATUSES,
  PC_PART_PLATFORM_STATES,
  PC_PART_PLATFORMS,
  PC_PART_REQUEST_KINDS,
  PC_PART_REQUEST_STATUSES,
  PC_PART_TIERS,
  TOPIC_STATUSES,
  CONFIG_AUTHORS,
  FETCH_ERROR_KINDS,
  ITEM_STAGES,
  RUN_STATUSES,
  RUN_TRIGGERS,
  SOURCE_HEALTH,
  SOURCE_TIERS,
  SOURCE_TYPES,
  type CompetitionKind,
  type EarningsDocument,
  type OssCategory,
  type SourceConfig,
  type EntityAccounts,
  type EntityKind,
  type GameSignalResult,
} from '@sheepfold/domain';
import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const sourceType = pgEnum('source_type', SOURCE_TYPES);
export const sourceTier = pgEnum('source_tier', SOURCE_TIERS);
export const sourceHealth = pgEnum('source_health', SOURCE_HEALTH);
export const configAuthor = pgEnum('config_author', CONFIG_AUTHORS);
export const runTrigger = pgEnum('run_trigger', RUN_TRIGGERS);
export const runStatus = pgEnum('run_status', RUN_STATUSES);
export const fetchErrorKind = pgEnum('fetch_error_kind', FETCH_ERROR_KINDS);
export const itemStage = pgEnum('item_stage', ITEM_STAGES);
export const bodySource = pgEnum('body_source', BODY_SOURCES);
export const llmCallStatus = pgEnum('llm_call_status', ['succeeded', 'failed']);
export const agentTaskKind = pgEnum('agent_task_kind', AGENT_TASK_KINDS);
export const agentRunStatus = pgEnum('agent_run_status', AGENT_RUN_STATUSES);
export const calendarKind = pgEnum('calendar_kind', CALENDAR_KINDS);
export const topicStatus = pgEnum('topic_status', TOPIC_STATUSES);
export const gameStatus = pgEnum('game_status', GAME_STATUSES);
export const gameKind = pgEnum('game_kind', GAME_KINDS);
export const gameImageSource = pgEnum('game_image_source', GAME_IMAGE_SOURCES);
export const gameMetric = pgEnum('game_metric', GAME_METRICS);
export const pcPartCategory = pgEnum('pc_part_category', PC_PART_CATEGORIES);
export const pcPartTier = pgEnum('pc_part_tier', PC_PART_TIERS);
export const pcPartPlatform = pgEnum('pc_part_platform', PC_PART_PLATFORMS);
export const pcPartModelStatus = pgEnum('pc_part_model_status', PC_PART_MODEL_STATUSES);
export const pcPartListingStatus = pgEnum('pc_part_listing_status', PC_PART_LISTING_STATUSES);
export const pcPartPlatformState = pgEnum('pc_part_platform_state', PC_PART_PLATFORM_STATES);
export const pcPartRequestKind = pgEnum('pc_part_request_kind', PC_PART_REQUEST_KINDS);
export const pcPartRequestStatus = pgEnum('pc_part_request_status', PC_PART_REQUEST_STATUSES);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const EMBEDDING_DIMENSIONS = 1024;

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** 由数据库触发器 set_updated_at 刷新，不经 ORM 的更新也一样 */
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const domains = pgTable('domains', {
  slug: text('slug').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  importanceCriteria: text('importance_criteria').notNull(),
  briefLimit: integer('brief_limit'),
  position: integer('position').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  ...timestamps,
});

export const entities = pgTable('entities', {
  slug: text('slug').primaryKey(),
  domain: text('domain').notNull(),
  name: text('name').notNull(),
  kind: text('kind').$type<EntityKind>().notNull(),
  aliases: text('aliases')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  tier: sourceTier('tier').notNull(),
  accounts: jsonb('accounts').$type<EntityAccounts>().notNull(),
  earningsSegment: text('earnings_segment'),
  position: integer('position').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  ...timestamps,
});

export const platformAccounts = pgTable(
  'platform_accounts',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    platform: text('platform').$type<'x' | 'wechat'>().notNull(),
    handle: text('handle').notNull(),
    domain: text('domain').notNull(),
    entitySlug: text('entity_slug'),
    externalId: text('external_id'),
    linkedAt: timestamp('linked_at', { withTimezone: true }),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    lastError: text('last_error'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [uniqueIndex('platform_accounts_platform_handle').on(table.platform, table.handle)],
);

export const sources = pgTable(
  'sources',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    type: sourceType('type').notNull(),
    domains: text('domains').array().notNull(),
    tier: sourceTier('tier').notNull(),
    language: text('language').notNull(),
    intervalMinutes: integer('interval_minutes').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    notes: text('notes'),
    entitySlug: text('entity_slug'),
    currentConfigId: integer('current_config_id').references((): AnyPgColumn => sourceConfigs.id),
    health: sourceHealth('health').notNull().default('pending'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastFetchedAt: timestamp('last_fetched_at', { withTimezone: true }),
    lastSucceededAt: timestamp('last_succeeded_at', { withTimezone: true }),
    nextFetchAt: timestamp('next_fetch_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('sources_slug_key').on(t.slug),
    index('sources_due_idx')
      .on(t.nextFetchAt)
      .where(sql`${t.enabled}`),
  ],
);

export const sourceConfigs = pgTable(
  'source_configs',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    spec: jsonb('spec').$type<SourceConfig>().notNull(),
    author: configAuthor('author').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('source_configs_source_version_key').on(t.sourceId, t.version)],
);

export const fetchRuns = pgTable(
  'fetch_runs',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    configId: integer('config_id').references(() => sourceConfigs.id),
    trigger: runTrigger('trigger').notNull(),
    status: runStatus('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    itemsFetched: integer('items_fetched'),
    itemsNew: integer('items_new'),
    errorKind: fetchErrorKind('error_kind'),
    errorMessage: text('error_message'),
  },
  (t) => [
    index('fetch_runs_started_idx').on(t.startedAt.desc()),
    index('fetch_runs_source_started_idx').on(t.sourceId, t.startedAt.desc()),
  ],
);

export const items = pgTable(
  'items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    summary: text('summary'),
    content: text('content'),
    author: text('author'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    discoveredAt: timestamp('discovered_at', { withTimezone: true }).notNull().defaultNow(),
    fetchRunId: integer('fetch_run_id').references(() => fetchRuns.id, { onDelete: 'set null' }),
    raw: jsonb('raw'),
    canonicalKey: text('canonical_key'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),

    stage: itemStage('stage').notNull().default('extract'),
    stageAttempts: smallint('stage_attempts').notNull().default(0),
    stageError: text('stage_error'),
    failedStage: itemStage('failed_stage'),
    queuedAt: timestamp('queued_at', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),

    body: text('body'),
    bodySource: bodySource('body_source'),
    language: text('language'),
    titleZh: text('title_zh'),
    summaryZh: text('summary_zh'),
    keyPoints: jsonb('key_points').$type<string[]>(),
    bodyZh: text('body_zh'),
    itemDomains: text('item_domains').array(),
    importance: smallint('importance'),
    importanceReason: text('importance_reason'),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),

    eventId: integer('event_id').references((): AnyPgColumn => events.id, { onDelete: 'set null' }),
    reportAt: timestamp('report_at', { withTimezone: true }),
    isOfficial: boolean('is_official'),
    clusteredAt: timestamp('clustered_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('items_source_external_key').on(t.sourceId, t.externalId),
    // 信源换了抓取方式（换接口、改抓首页）时外部 ID 会变，同一链接仍只收一条
    uniqueIndex('items_source_url_key').on(t.sourceId, t.url),
    index('items_discovered_idx').on(t.discoveredAt.desc()),
    index('items_source_discovered_idx').on(t.sourceId, t.discoveredAt.desc()),
    index('items_stage_idx')
      .on(t.stage, t.queuedAt)
      .where(sql`${t.stage} in ('extract', 'enrich', 'embed')`),
    index('items_feed_idx')
      .on(sql`coalesce(${t.publishedAt}, ${t.discoveredAt}) desc`, t.id.desc())
      .where(sql`${t.stage} = 'done'`),
    index('items_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('items_event_idx').on(t.eventId, t.reportAt),
    index('items_report_in_event_idx')
      .on(t.reportAt)
      .where(sql`${t.eventId} is not null`),
    uniqueIndex('items_canonical_key')
      .on(t.canonicalKey)
      .where(sql`${t.canonicalKey} is not null`),
    index('items_cluster_idx')
      .on(t.queuedAt)
      .where(sql`${t.stage} = 'done' and ${t.clusteredAt} is null`),
  ],
);

export const events = pgTable(
  'events',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    titleZh: text('title_zh').notNull(),
    summaryZh: text('summary_zh'),
    domains: text('domains').array().notNull(),
    importance: smallint('importance').notNull(),
    bestTier: sourceTier('best_tier').notNull(),
    firstReportItemId: integer('first_report_item_id').references((): AnyPgColumn => items.id, {
      onDelete: 'set null',
    }),
    firstReportedAt: timestamp('first_reported_at', { withTimezone: true }).notNull(),
    officialItemId: integer('official_item_id').references((): AnyPgColumn => items.id, {
      onDelete: 'set null',
    }),
    officialAt: timestamp('official_at', { withTimezone: true }),
    itemCount: integer('item_count').notNull(),
    sourceCount: integer('source_count').notNull(),
    lastItemAt: timestamp('last_item_at', { withTimezone: true }).notNull(),
    buzz: real('buzz').notNull().default(0),
    buzzUpdatedAt: timestamp('buzz_updated_at', { withTimezone: true }),
    topicsCheckedAt: timestamp('topics_checked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('events_last_item_idx').on(t.lastItemAt.desc()),
    index('events_first_reported_idx').on(t.firstReportedAt.desc()),
    // 删条目时数据库要按这两列找引用它的事件，没有索引就是逐条全表扫
    index('events_first_report_item_idx').on(t.firstReportItemId),
    index('events_official_item_idx').on(t.officialItemId),
  ],
);

export const dailyBriefs = pgTable('daily_briefs', {
  day: date('day', { mode: 'string' }).primaryKey(),
  intro: text('intro').notNull(),
  entries: jsonb('entries')
    .$type<{ eventId: number; comment: string; domain?: string }[]>()
    .notNull(),
  model: text('model').notNull(),
  generatedAt: timestamp('generated_at', { withTimezone: true }).notNull().defaultNow(),
  coversUntil: timestamp('covers_until', { withTimezone: true }).notNull(),
  final: boolean('final').notNull().default(true),
  updatedAt: updatedAt(),
});

export const llmCalls = pgTable(
  'llm_calls',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    purpose: text('purpose').notNull(),
    model: text('model').notNull(),
    itemId: integer('item_id').references(() => items.id, { onDelete: 'set null' }),
    status: llmCallStatus('status').notNull(),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    durationMs: integer('duration_ms').notNull(),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('llm_calls_created_idx').on(t.createdAt.desc())],
);

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    kind: agentTaskKind('kind').notNull(),
    subject: text('subject'),
    status: agentRunStatus('status').notNull().default('running'),
    outcome: text('outcome'),
    summary: text('summary'),
    executor: text('executor').notNull(),
    model: text('model').notNull(),
    branch: text('branch'),
    tokens: integer('tokens'),
    log: text('log'),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('agent_runs_started_idx').on(t.startedAt.desc()),
    index('agent_runs_kind_subject_idx').on(t.kind, t.subject, t.startedAt.desc()),
  ],
);

export const agentActions = pgTable(
  'agent_actions',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    runId: integer('run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    subject: text('subject').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('agent_actions_run_idx').on(t.runId)],
);

export const modelRankings = pgTable(
  'model_rankings',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    source: text('source').notNull().default('lmarena'),
    arena: text('arena').notNull(),
    publishDate: date('publish_date', { mode: 'string' }).notNull(),
    rank: integer('rank').notNull(),
    modelName: text('model_name').notNull(),
    organization: text('organization'),
    license: text('license'),
    rating: real('rating').notNull(),
    ratingLower: real('rating_lower'),
    ratingUpper: real('rating_upper'),
    votes: integer('votes'),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('model_rankings_key').on(t.source, t.arena, t.publishDate, t.modelName),
    index('model_rankings_latest_idx').on(t.source, t.arena, t.publishDate.desc(), t.rank),
  ],
);

export const llmBenchmarks = pgTable(
  'llm_benchmarks',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    day: date('day', { mode: 'string' }).notNull(),
    modelId: text('model_id').notNull(),
    name: text('name').notNull(),
    creator: text('creator'),
    intelligenceIndex: real('intelligence_index'),
    codingIndex: real('coding_index'),
    mathIndex: real('math_index'),
    priceBlended: real('price_blended'),
    priceInput: real('price_input'),
    priceOutput: real('price_output'),
    outputSpeed: real('output_speed'),
    timeToFirstToken: real('time_to_first_token'),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('llm_benchmarks_key').on(t.day, t.modelId),
    index('llm_benchmarks_day_idx').on(t.day.desc()),
  ],
);

export const giveaways = pgTable(
  'giveaways',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    platforms: text('platforms').notNull(),
    worth: text('worth'),
    imageUrl: text('image_url'),
    url: text('url').notNull(),
    description: text('description'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('giveaways_key').on(t.source, t.externalId)],
);

export const competitions = pgTable(
  'competitions',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    kind: text('kind').$type<CompetitionKind>().notNull(),
    organizer: text('organizer'),
    platform: text('platform'),
    url: text('url').notNull(),
    topics: text('topics')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    summaryZh: text('summary_zh'),
    prize: text('prize'),
    prizeUsd: real('prize_usd'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    registrationDeadline: timestamp('registration_deadline', { withTimezone: true }),
    submissionDeadline: timestamp('submission_deadline', { withTimezone: true }),
    closesAt: timestamp('closes_at', { withTimezone: true }),
    restrictions: text('restrictions'),
    needsReview: text('needs_review'),
    hidden: boolean('hidden').notNull().default(false),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('competitions_key').on(t.source, t.externalId),
    index('competitions_closes_idx').on(t.closesAt),
  ],
);

export const earningsReports = pgTable(
  'earnings_reports',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    company: text('company').notNull(),
    companyName: text('company_name').notNull(),
    periodEnd: date('period_end').notNull(),
    periodLabel: text('period_label').notNull(),
    disclosedOn: date('disclosed_on').notNull(),
    currency: text('currency'),
    revenue: doublePrecision('revenue'),
    revenueYoy: doublePrecision('revenue_yoy'),
    netIncome: doublePrecision('net_income'),
    netIncomeYoy: doublePrecision('net_income_yoy'),
    netIncomePrevious: doublePrecision('net_income_previous'),
    segmentRevenue: doublePrecision('segment_revenue'),
    segmentRevenueYoy: doublePrecision('segment_revenue_yoy'),
    segmentLabel: text('segment_label'),
    summaryZh: text('summary_zh').notNull().default(''),
    keyPoints: text('key_points')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    documents: jsonb('documents').$type<EarningsDocument[]>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('earnings_reports_key').on(t.company, t.periodEnd),
    index('earnings_reports_disclosed_idx').on(t.disclosedOn),
  ],
);

export const ossProjects = pgTable(
  'oss_projects',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    githubId: text('github_id').notNull(),
    fullName: text('full_name').notNull(),
    description: text('description'),
    descriptionZh: text('description_zh'),
    homepage: text('homepage'),
    language: text('language'),
    topics: text('topics')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    category: text('category').$type<OssCategory>(),
    stars: integer('stars').notNull(),
    starsWeekAgo: integer('stars_week_ago'),
    repoCreatedAt: timestamp('repo_created_at', { withTimezone: true }).notNull(),
    pushedAt: timestamp('pushed_at', { withTimezone: true }),
    archived: boolean('archived').notNull().default(false),
    classifiedAt: timestamp('classified_at', { withTimezone: true }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    statsAt: timestamp('stats_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('oss_projects_github_id').on(t.githubId),
    index('oss_projects_category_idx').on(t.category),
  ],
);

export const ossStarSnapshots = pgTable(
  'oss_star_snapshots',
  {
    projectId: integer('project_id')
      .notNull()
      .references(() => ossProjects.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    stars: integer('stars').notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.day] })],
);

export const mobileGames = pgTable('mobile_games', {
  appId: text('app_id').primaryKey(),
  name: text('name').notNull(),
  publisher: text('publisher'),
  iconUrl: text('icon_url'),
  url: text('url'),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: updatedAt(),
});

export const mobileGameRanks = pgTable(
  'mobile_game_ranks',
  {
    day: date('day', { mode: 'string' }).notNull(),
    appId: text('app_id')
      .notNull()
      .references(() => mobileGames.appId),
    rank: integer('rank').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.appId] }),
    index('mobile_game_ranks_app_idx').on(t.appId),
  ],
);

/** 由仓库外的任务写入 */
export const mobileGameRevenue = pgTable(
  'mobile_game_revenue',
  {
    day: date('day', { mode: 'string' }).notNull(),
    appId: text('app_id')
      .notNull()
      .references(() => mobileGames.appId),
    revenue: doublePrecision('revenue').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.appId] }),
    index('mobile_game_revenue_app_idx').on(t.appId),
  ],
);

export const calendarEntries = pgTable(
  'calendar_entries',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    kind: calendarKind('kind').notNull(),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    title: text('title').notNull(),
    subject: text('subject').notNull(),
    url: text('url'),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('calendar_entries_key').on(t.kind, t.externalId),
    index('calendar_entries_date_idx').on(t.date),
  ],
);

export const games = pgTable(
  'games',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    steamAppId: integer('steam_app_id'),
    demoAppIds: integer('demo_app_ids')
      .array()
      .notNull()
      .default(sql`'{}'::int[]`),
    name: text('name').notNull(),
    nameZh: text('name_zh'),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    nameKeys: text('name_keys')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    developers: text('developers')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    publishers: text('publishers')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    genres: text('genres')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: gameStatus('status').notNull().default('unlisted'),
    releaseDate: text('release_date'),
    releasedOn: date('released_on', { mode: 'string' }),
    imageUrl: text('image_url'),
    imageSource: gameImageSource('image_source'),
    coverCheckedAt: timestamp('cover_checked_at', { withTimezone: true }),
    description: text('description'),
    isIdle: boolean('is_idle').notNull().default(false),
    kind: gameKind('kind'),
    majorStudio: text('major_studio'),
    judgeReason: text('judge_reason'),
    blurb: text('blurb'),
    blurbAt: timestamp('blurb_at', { withTimezone: true }),
    steamCheckedAt: timestamp('steam_checked_at', { withTimezone: true }),
    lastSeenOnSteamAt: timestamp('last_seen_on_steam_at', { withTimezone: true }),
    followersCheckedAt: timestamp('followers_checked_at', { withTimezone: true }),
    listed: boolean('listed').notNull().default(false),
    buzz: real('buzz').notNull().default(0),
    signals: jsonb('signals').$type<GameSignalResult[]>().notNull().default([]),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }),
    firstListedAt: timestamp('first_listed_at', { withTimezone: true }),
    lastListedAt: timestamp('last_listed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('games_steam_app_id_key').on(t.steamAppId),
    index('games_name_keys_idx').using('gin', t.nameKeys),
    index('games_listed_idx').on(t.listed, t.buzz.desc()),
    index('games_last_listed_idx').on(t.lastListedAt.desc()),
  ],
);

/** RAWG 的图国内打不开，下载下来由我们自己提供 */
export const gameCoverFiles = pgTable('game_cover_files', {
  gameId: integer('game_id')
    .primaryKey()
    .references(() => games.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  data: bytea('data').notNull(),
  updatedAt: updatedAt(),
});

export const gameSamples = pgTable(
  'game_samples',
  {
    gameId: integer('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    metric: gameMetric('metric').notNull(),
    sampledAt: timestamp('sampled_at', { withTimezone: true }).notNull(),
    value: integer('value').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.metric, t.sampledAt] })],
);

export const gameMentions = pgTable(
  'game_mentions',
  {
    gameId: integer('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    itemId: integer('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    main: boolean('main'),
    counted: boolean('counted'),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.itemId] }),
    index('game_mentions_item_idx').on(t.itemId),
  ],
);

export const topics = pgTable(
  'topics',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    domains: text('domains').array().notNull(),
    status: topicStatus('status').notNull().default('active'),
    mergedIntoId: integer('merged_into_id').references((): AnyPgColumn => topics.id),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    embeddedAt: timestamp('embedded_at', { withTimezone: true }),
    backfilledAt: timestamp('backfilled_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('topics_status_idx').on(t.status)],
);

export const eventTopics = pgTable(
  'event_topics',
  {
    eventId: integer('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    assignedBy: text('assigned_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.topicId] }),
    index('event_topics_topic_idx').on(t.topicId),
  ],
);

export const trendAnalyses = pgTable(
  'trend_analyses',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    agentRunId: integer('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('trend_analyses_key').on(t.topicId, t.weekStart)],
);

export const demoSyncRuns = pgTable(
  'demo_sync_runs',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    trigger: runTrigger('trigger').notNull(),
    status: runStatus('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    rowsWritten: integer('rows_written'),
    rowsDeleted: integer('rows_deleted'),
    tables: jsonb('tables').$type<Record<string, { written: number; deleted: number }>>(),
    errorMessage: text('error_message'),
  },
  (t) => [index('demo_sync_runs_started_idx').on(t.startedAt.desc())],
);

export const steamApps = pgTable(
  'steam_apps',
  {
    appId: integer('app_id').primaryKey(),
    name: text('name').notNull(),
    nameEn: text('name_en'),
    nameKeys: text('name_keys')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    developers: text('developers')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    publishers: text('publishers')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    releasedOn: date('released_on', { mode: 'string' }),
    releaseText: text('release_text'),
    comingSoon: boolean('coming_soon').notNull().default(false),
    earlyAccess: boolean('early_access').notNull().default(false),
    reviewCount: integer('review_count').notNull().default(0),
    reviewPositive: smallint('review_positive'),
    platforms: text('platforms')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    priceCny: integer('price_cny'),
    priceUsd: integer('price_usd'),
    discountPct: smallint('discount_pct').notNull().default(0),
    cnAvailable: boolean('cn_available').notNull().default(true),
    demoAppIds: integer('demo_app_ids')
      .array()
      .notNull()
      .default(sql`'{}'::int[]`),
    firstSeenOn: date('first_seen_on', { mode: 'string' }).notNull(),
    removedOn: date('removed_on', { mode: 'string' }),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('steam_apps_name_keys_idx').using('gin', t.nameKeys),
    index('steam_apps_released_idx').on(t.releasedOn),
  ],
);

export const steamAppHistory = pgTable(
  'steam_app_history',
  {
    appId: integer('app_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    reviewCount: integer('review_count').notNull(),
    reviewPositive: smallint('review_positive'),
    priceCny: integer('price_cny'),
    discountPct: smallint('discount_pct').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.day] }), index('steam_app_history_day_idx').on(t.day)],
);

export const steamAppEvents = pgTable(
  'steam_app_events',
  {
    appId: integer('app_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    kind: text('kind').notNull(),
    detail: text('detail'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.appId, t.day, t.kind] }),
    index('steam_app_events_day_idx').on(t.day),
  ],
);

export const miniGames = pgTable(
  'mini_games',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    developer: text('developer'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    iconUrl: text('icon_url'),
    aiMade: boolean('ai_made').notNull().default(false),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('mini_games_name_key').on(t.nameKey)],
);

export const miniGameListings = pgTable(
  'mini_game_listings',
  {
    platform: text('platform').notNull(),
    platformId: text('platform_id').notNull(),
    gameId: integer('game_id')
      .notNull()
      .references(() => miniGames.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url'),
    developer: text('developer'),
    releasedOn: date('released_on', { mode: 'string' }),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.platformId] }),
    index('mini_game_listings_game_idx').on(t.gameId),
  ],
);

export const miniGameRanks = pgTable(
  'mini_game_ranks',
  {
    day: date('day', { mode: 'string' }).notNull(),
    chart: text('chart').notNull(),
    platform: text('platform').notNull(),
    platformId: text('platform_id').notNull(),
    rank: smallint('rank').notNull(),
    latestRank: smallint('latest_rank').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.chart, t.platform, t.platformId] }),
    index('mini_game_ranks_listing_idx').on(t.platform, t.platformId, t.day),
  ],
);

export const miniGameSamples = pgTable(
  'mini_game_samples',
  {
    day: date('day', { mode: 'string' }).notNull(),
    platform: text('platform').notNull(),
    platformId: text('platform_id').notNull(),
    followers: integer('followers'),
    reviews: integer('reviews'),
    reservations: integer('reservations'),
    rating: real('rating'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.day, t.platform, t.platformId] })],
);

export const pcPartModels = pgTable(
  'pc_part_models',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    category: pcPartCategory('category').notNull(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    tier: pcPartTier('tier').notNull(),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    releasedOn: date('released_on', { mode: 'string' }),
    status: pcPartModelStatus('status').notNull().default('active'),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
    hidden: boolean('hidden').notNull().default(false),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('pc_part_models_name_key').on(t.nameKey)],
);

export const pcPartListings = pgTable(
  'pc_part_listings',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    modelId: integer('model_id')
      .notNull()
      .references(() => pcPartModels.id, { onDelete: 'cascade' }),
    platform: pcPartPlatform('platform').notNull(),
    itemId: text('item_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    shop: text('shop').notNull(),
    status: pcPartListingStatus('status').notNull().default('active'),
    removedReason: text('removed_reason'),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    followedAt: timestamp('followed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('pc_part_listings_item_key').on(t.platform, t.itemId),
    index('pc_part_listings_model_idx').on(t.modelId),
  ],
);

export const pcPartPrices = pgTable(
  'pc_part_prices',
  {
    listingId: integer('listing_id')
      .notNull()
      .references(() => pcPartListings.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    price: doublePrecision('price').notNull(),
    finalPrice: doublePrecision('final_price').notNull(),
    promo: text('promo'),
    inStock: boolean('in_stock').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.day] }), index('pc_part_prices_day_idx').on(t.day)],
);

export const pcPartPlatformStates = pgTable('pc_part_platform_states', {
  platform: pcPartPlatform('platform').primaryKey(),
  state: pcPartPlatformState('state').notNull().default('ok'),
  message: text('message'),
  since: timestamp('since', { withTimezone: true }).notNull().defaultNow(),
  attemptedAt: timestamp('attempted_at', { withTimezone: true }),
  sessionStartedAt: timestamp('session_started_at', { withTimezone: true }),
  sessionUntil: timestamp('session_until', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  pagesDay: date('pages_day', { mode: 'string' }),
  pages: integer('pages').notNull().default(0),
  failures: integer('failures').notNull().default(0),
  blockedAt: timestamp('blocked_at', { withTimezone: true }),
  updatedAt: updatedAt(),
});

export const pcPartRequests = pgTable(
  'pc_part_requests',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    platform: pcPartPlatform('platform').notNull(),
    kind: pcPartRequestKind('kind').notNull(),
    query: text('query').notNull(),
    modelId: integer('model_id').references(() => pcPartModels.id, { onDelete: 'cascade' }),
    note: text('note'),
    status: pcPartRequestStatus('status').notNull().default('pending'),
    result: text('result'),
    agentRunId: integer('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (t) => [index('pc_part_requests_status_idx').on(t.status, t.createdAt)],
);

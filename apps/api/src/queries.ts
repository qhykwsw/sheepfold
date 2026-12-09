import {
  getArenaLeaderboard,
  getLlmBenchmarks,
  getDailyBrief,
  getEventDetail,
  getItemDetail,
  getTopic,
  getTopicSeries,
  latestTrendTitles,
  listActiveTopics,
  listDomains,
  listTopicEvents,
  listTrendAnalyses,
  getEarningsReport,
  getMobileChart,
  getMobileGameDetail,
  getMobileRevenueBounds,
  getMobileRevenueRanking,
  listEarningsCalendar,
  listEarningsReports,
  listFeedItems,
  listGiveaways,
  listOpenCompetitions,
  listOssProjects,
  listHotEvents,
  listLicenseBatches,
  searchEvents,
  searchItems,
  type Database,
} from '@sheepfold/db';
import {
  balanceByDomain,
  AA_MEDIA_ARENAS,
  type AaMediaArena,
  type Arena,
  ARENAS,
  COLUMN_PATHS,
  columnDomains,
  type CompetitionKind,
  type DomainSlug,
  EARNINGS_WINDOW_DAYS,
  earningsReportPath,
  eventPath,
  isFeedExcerpt,
  itemPath,
  licenseBatchPath,
  mobileGamePath,
  OSS_CATEGORY_LABELS,
  OSS_NEW_DAYS,
  ossCategoriesOf,
  type OssCategory,
  type RankingSource,
  resolveMobileRevenueWindow,
  selectableMonths,
  shanghaiDay,
  shiftDay,
  topicPath,
} from '@sheepfold/domain';
import { getColumnGame, listColumnGames } from './games';

// Artificial Analysis 要求使用其数据时注明出处
const ATTRIBUTION: Record<RankingSource, string> = {
  lmarena:
    'LMArena leaderboard-dataset (https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset)',
  artificial_analysis: 'Artificial Analysis (https://artificialanalysis.ai/)',
};

const BODY_LIMIT = 20_000;

export function createQueries(db: Database, siteUrl: string, fullText: boolean) {
  const link = (path: string) => new URL(path, siteUrl).toString();
  const withEventLink = <T extends { id: number }>(event: T) => ({
    ...event,
    link: link(eventPath(event.id)),
  });
  const withItemLink = <T extends { id: number }>(item: T) => ({
    ...item,
    link: link(itemPath(item.id)),
  });

  return {
    async domains() {
      return (await listDomains(db)).map(({ slug, name, description }) => ({
        slug,
        name,
        description,
      }));
    },

    async brief(date?: string) {
      const brief = await getDailyBrief(db, date);
      if (!brief) return null;
      return {
        ...brief,
        entries: brief.entries.map((entry) => ({ ...entry, event: withEventLink(entry.event) })),
      };
    },

    async hot(options: { domain?: DomainSlug | undefined; limit: number }) {
      return (await listHotEvents(db, new Date(), options)).map(withEventLink);
    },

    async event(id: number) {
      const detail = await getEventDetail(db, id);
      if (!detail) return null;
      return { event: withEventLink(detail.event), timeline: detail.timeline.map(withItemLink) };
    },

    async feed(options: {
      domain?: DomainSlug | undefined;
      importantOnly?: boolean | undefined;
      limit: number;
    }) {
      return (await listFeedItems(db, options)).map(withItemLink);
    },

    async item(id: number, includeBody: boolean) {
      const item = await getItemDetail(db, id);
      if (!item || item.stage !== 'done') return null;
      const { body, bodyZh, stage: _stage, ...rest } = item;
      return withItemLink({
        ...rest,
        bodyIsExcerpt: isFeedExcerpt(item),
        ...(includeBody
          ? {
              body: fullText ? (body?.slice(0, BODY_LIMIT) ?? null) : null,
              bodyZh: fullText ? (bodyZh?.slice(0, BODY_LIMIT) ?? null) : null,
            }
          : {}),
      });
    },

    async search(query: string, limit: number) {
      const [events, items] = await Promise.all([
        searchEvents(db, query, limit),
        searchItems(db, query, limit),
      ]);
      return { events: events.map(withEventLink), items: items.map(withItemLink) };
    },

    async models(source: RankingSource, arena: string, limit: number) {
      const valid =
        source === 'lmarena'
          ? ARENAS.includes(arena as Arena)
          : AA_MEDIA_ARENAS.includes(arena as AaMediaArena);
      if (!valid) return null;
      const board = await getArenaLeaderboard(db, source, arena as Arena | AaMediaArena, limit);
      return board ? { ...board, attribution: ATTRIBUTION[source] } : null;
    },

    async llmBenchmarks(limit: number) {
      const benchmarks = await getLlmBenchmarks(db, limit);
      return benchmarks ? { ...benchmarks, attribution: ATTRIBUTION.artificial_analysis } : null;
    },

    giveaways: () => listGiveaways(db, new Date()),

    async competitions(kind: CompetitionKind | undefined) {
      const rows = await listOpenCompetitions(db, new Date());
      return rows
        .filter((row) => !kind || row.kind === kind)
        .map(({ hidden: _hidden, ...row }) => row);
    },

    indieGames: (window: number | null, onlyNew: boolean) =>
      listColumnGames(db, link, 'indie', window, onlyNew),
    indieGame: (id: number) => getColumnGame(db, link, 'indie', id),

    async topics() {
      const today = shanghaiDay(new Date());
      const [topics, domains] = await Promise.all([listActiveTopics(db), listDomains(db)]);
      const ids = topics.map((t) => t.id);
      const [series, analyses] = await Promise.all([
        getTopicSeries(db, ids, shiftDay(today, -13), today),
        latestTrendTitles(db, ids),
      ]);
      const rows = topics
        .map((topic) => {
          const days = series.get(topic.id) ?? [];
          const sum = (from: number, to: number) =>
            Math.round(days.slice(from, to).reduce((total, d) => total + d.buzz, 0));
          return {
            id: topic.id,
            name: topic.name,
            description: topic.description,
            domains: topic.domains,
            eventCount: topic.eventCount,
            buzzLast7Days: sum(7, 14),
            buzzPrevious7Days: sum(0, 7),
            latestAnalysis: analyses.get(topic.id) ?? null,
            link: link(topicPath(topic.id)),
          };
        })
        .sort((a, b) => b.buzzLast7Days - a.buzzLast7Days);
      return balanceByDomain(
        rows,
        (row) => row.domains,
        domains.map((domain) => domain.slug),
      );
    },

    async topic(id: number, days: number) {
      const topic = await getTopic(db, id);
      if (!topic) return null;
      const today = shanghaiDay(new Date());
      const [series, analyses, events] = await Promise.all([
        getTopicSeries(db, [topic.id], shiftDay(today, -(days - 1)), today),
        listTrendAnalyses(db, topic.id, 1),
        listTopicEvents(db, topic.id, new Date(Date.now() - days * 86_400_000), 50),
      ]);
      return {
        topic: { ...topic, link: link(topicPath(topic.id)) },
        series: series.get(topic.id) ?? [],
        latestAnalysis: analyses[0] ?? null,
        events: events.map(withEventLink),
      };
    },

    async mobileRevenue(period?: string) {
      const bounds = await getMobileRevenueBounds(db);
      const chart = bounds.lastRankDay ? await getMobileChart(db, bounds.lastRankDay) : [];
      if (!bounds.lastRevenueDay || !bounds.firstRevenueDay) {
        return { estimates: null, chart: { day: bounds.lastRankDay, games: chart } };
      }
      const window = resolveMobileRevenueWindow(period, bounds.lastRevenueDay);
      const rows = await getMobileRevenueRanking(db, window, window.previous);
      return {
        note: '收入是按 iOS 畅销榜名次推算的估计值（元，iOS 加安卓），误差较大，不是公司披露的数',
        estimates: {
          from: window.from,
          to: window.to,
          previous: window.previous,
          months: selectableMonths(bounds.firstRevenueDay, bounds.lastRevenueDay),
          games: rows,
        },
        chart: { day: bounds.lastRankDay, games: chart },
        link: link(COLUMN_PATHS.mobileRevenue),
      };
    },

    async ossProjects(options: {
      category?: OssCategory;
      sort?: 'growth' | 'stars';
      limit?: number;
    }) {
      const now = new Date();
      const domains = await listDomains(db);
      const categories = options.category
        ? [options.category]
        : domains.flatMap((domain) => ossCategoriesOf(domain.slug));
      const sort = options.sort ?? 'growth';
      const rows = await listOssProjects(db, {
        categories,
        sort,
        limit: options.limit ?? 50,
        now,
      });
      return {
        sort,
        categories: categories.map((slug) => ({ slug, name: OSS_CATEGORY_LABELS[slug] })),
        note: '类别和中文简介由模型根据仓库简介判断；growth 是近 7 天新增的星数',
        projects: rows.map((row) => ({
          ...row,
          categoryName: row.category ? OSS_CATEGORY_LABELS[row.category] : null,
          url: `https://github.com/${row.fullName}`,
          isNew: now.getTime() - row.repoCreatedAt.getTime() < OSS_NEW_DAYS * 86_400_000,
        })),
        link: link(COLUMN_PATHS.oss),
      };
    },

    async mobileGame(appId: string) {
      const detail = await getMobileGameDetail(db, appId);
      if (!detail) return null;
      return {
        note: '收入是按 iOS 畅销榜名次推算的估计值（元，iOS 加安卓），误差较大，不是公司披露的数',
        ...detail,
        link: link(mobileGamePath(appId)),
      };
    },

    async earnings(domain?: string) {
      const today = shanghaiDay(new Date());
      const since = shiftDay(today, -EARNINGS_WINDOW_DAYS);
      const active = await listDomains(db);
      const slugs = columnDomains('earnings').filter(
        (slug) => active.some((d) => d.slug === slug) && (!domain || slug === domain),
      );
      const [reports, scheduled] = await Promise.all([
        listEarningsReports(db, since, slugs),
        listEarningsCalendar(db, today, shiftDay(today, 60)),
      ]);
      return {
        note: '金额是原币种的元；segmentRevenue 是每家公司单独看的重点业务（游戏业务、数据中心、云业务等），segmentLabel 是公司的叫法',
        earnings: reports.map((report) => ({
          ...report,
          link: link(earningsReportPath(report.id)),
        })),
        upcomingEarnings: scheduled.filter(
          (row) =>
            row.detail.disclosed !== true &&
            (typeof row.detail.domain !== 'string' || slugs.includes(row.detail.domain)),
        ),
        link: link(COLUMN_PATHS.earnings),
      };
    },

    async licenseBatches() {
      const since = shiftDay(shanghaiDay(new Date()), -EARNINGS_WINDOW_DAYS);
      const batches = await listLicenseBatches(db, 80);
      return {
        licenseBatches: batches
          .filter((batch) => batch.date >= since)
          .map((batch) => ({ ...batch, link: link(licenseBatchPath(batch.id)) })),
        link: link(COLUMN_PATHS.licenses),
      };
    },

    async earningsReport(id: number) {
      const found = await getEarningsReport(db, id);
      if (!found) return null;
      return {
        ...found.report,
        link: link(earningsReportPath(id)),
        events: found.events.map((event) => ({ ...event, link: link(eventPath(event.id)) })),
      };
    },
  };
}

export type Queries = ReturnType<typeof createQueries>;

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AA_MEDIA_ARENAS,
  ARENAS,
  COMPETITION_KINDS,
  DomainSlug,
  GAME_PORTAL_NAMES,
  GAME_RECENT_DAYS,
  GAME_SIGNAL_THRESHOLDS,
  GAME_WINDOW_DAYS,
  OSS_CATEGORIES,
  OSS_CATEGORY_LABELS,
  RANKING_SOURCES,
} from '@sheepfold/domain';
import { z } from 'zod';
import type { Queries } from './queries';
import { json, readOnly } from './mcp-result';

export function createMcpServer(
  queries: Queries,
  fullText: boolean,
  extend?: (server: McpServer) => void,
): McpServer {
  const server = new McpServer({ name: 'sheepfold', version: '0.1.0' });

  server.registerTool(
    'get_daily_brief',
    {
      title: '每日简报',
      description: '某天（默认最新一期）的每日简报：导语和前一天最重要的事件及点评',
      inputSchema: {
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      },
      annotations: readOnly,
    },
    async ({ date }) => json(await queries.brief(date)),
  );

  server.registerTool(
    'list_domains',
    {
      title: '领域',
      description: '在用的领域及其关注说明；其他工具的 domain 参数取这里的 slug',
      inputSchema: {},
      annotations: readOnly,
    },
    async () => json(await queries.domains()),
  );

  server.registerTool(
    'list_hot_events',
    {
      title: '热点',
      description:
        '最近 48 小时被多个信源提到的事件，按讨论度排序；不指定领域时几个领域混排，前 k 个里每个领域至少占 k/(领域数+1) 个',
      inputSchema: {
        domain: DomainSlug.optional().describe('只看某个领域，取值见 list_domains'),
        limit: z.number().int().min(1).max(50).default(20),
      },
      annotations: readOnly,
    },
    async ({ domain, limit }) => json(await queries.hot({ domain, limit })),
  );

  server.registerTool(
    'get_event',
    {
      title: '事件详情',
      description: '事件的首报、官方发布和全部报道的时间线',
      inputSchema: { id: z.number().int().positive() },
      annotations: readOnly,
    },
    async ({ id }) => json(await queries.event(id)),
  );

  server.registerTool(
    'list_feed',
    {
      title: '快讯',
      description: '按时间倒序的最新条目，标题和摘要已译为中文',
      inputSchema: {
        domain: DomainSlug.optional().describe('只看某个领域，取值见 list_domains'),
        important_only: z.boolean().default(false).describe('只看重要度 70 以上的'),
        limit: z.number().int().min(1).max(100).default(30),
      },
      annotations: readOnly,
    },
    async ({ domain, important_only, limit }) =>
      json(await queries.feed({ domain, importantOnly: important_only, limit })),
  );

  server.registerTool(
    'get_item',
    {
      title: '条目详情',
      description: fullText
        ? '条目的中文标题、摘要、要点；include_body 时同时返回原文和中文译文正文。bodyIsExcerpt 为 true 时正文只是信源给的开头一段，全文见 url'
        : '条目的中文标题、摘要、要点；这里不提供正文，include_body 时 body 和 bodyZh 都是 null，原文见 url',
      inputSchema: {
        id: z.number().int().positive(),
        include_body: z.boolean().default(false),
      },
      annotations: readOnly,
    },
    async ({ id, include_body }) => json(await queries.item(id, include_body)),
  );

  server.registerTool(
    'search',
    {
      title: '搜索',
      description: '按关键词搜索事件和条目，多个关键词用空格分隔，需同时出现',
      inputSchema: {
        query: z.string().min(1).max(100),
        limit: z.number().int().min(1).max(50).default(20),
      },
      annotations: readOnly,
    },
    async ({ query, limit }) => json(await queries.search(query, limit)),
  );

  server.registerTool(
    'list_topics',
    {
      title: '趋势话题',
      description:
        '由 agent 维护的长期话题，按近 7 天讨论度排序（几个领域混排，前 k 个里每个领域至少占 k/(领域数+1) 个），附最近一篇趋势解读的标题',
      annotations: readOnly,
    },
    async () => json(await queries.topics()),
  );

  server.registerTool(
    'get_topic_trend',
    {
      title: '话题趋势',
      description: '话题每天的讨论度、最近一篇趋势解读全文和近期事件',
      inputSchema: {
        id: z.number().int().positive(),
        days: z.number().int().min(7).max(180).default(90),
      },
      annotations: readOnly,
    },
    async ({ id, days }) => json(await queries.topic(id, days)),
  );

  server.registerTool(
    'get_model_rankings',
    {
      title: '模型排行',
      description:
        '对战榜单的最新排名，含与上一期相比的名次变化。source=lmarena 时 arena 取 ' +
        `${ARENAS.join('、')}；source=artificial_analysis 时取 ${AA_MEDIA_ARENAS.join('、')}。转引时须注明 attribution 里的数据来源`,
      inputSchema: {
        source: z.enum(RANKING_SOURCES).default('lmarena'),
        arena: z
          .enum([...new Set([...ARENAS, ...AA_MEDIA_ARENAS])] as [string, ...string[]])
          .default('text'),
        limit: z.number().int().min(1).max(100).default(30),
      },
      annotations: readOnly,
    },
    async ({ source, arena, limit }) =>
      json(
        (await queries.models(source, arena, limit)) ?? {
          error: `${source} 没有 ${arena} 这个榜单`,
        },
      ),
  );

  server.registerTool(
    'get_llm_benchmarks',
    {
      title: '大模型评测',
      description:
        'Artificial Analysis 的大模型评测快照：智能指数、编程和数学指数、每百万 token 价格、输出速度和首 token 延迟，按智能指数排序。转引时须注明数据来源',
      inputSchema: { limit: z.number().int().min(1).max(200).default(30) },
      annotations: readOnly,
    },
    async ({ limit }) => json(await queries.llmBenchmarks(limit)),
  );

  server.registerTool(
    'list_giveaways',
    {
      title: '喜加一',
      description: '正在限时免费领取和即将免费的游戏',
      annotations: readOnly,
    },
    async () => json(await queries.giveaways()),
  );

  server.registerTool(
    'list_ai_competitions',
    {
      title: 'AI 比赛',
      description:
        '眼下还能报名或提交的 AI 比赛，按截止时间从近到远：名称、主办方、类别、报名和提交的截止时间、奖金、参赛限制和主办方的页面。needsReview 有内容表示没能用主办方的页面核实，报名以主办方的页面为准',
      inputSchema: {
        kind: z
          .enum(COMPETITION_KINDS)
          .optional()
          .describe(
            '类别：algorithm 算法与数据科学，academic 学术挑战赛，hackathon 黑客松与应用开发，aigc AIGC 创作；不传是全部',
          ),
      },
      annotations: readOnly,
    },
    async ({ kind }) => json(await queries.competitions(kind)),
  );

  server.registerTool(
    'list_indie_games',
    {
      title: '独立游戏',
      description: `最近讨论度高的独立游戏：最近 ${GAME_WINDOW_DAYS} 天里 Steam 峰值在线 ${GAME_SIGNAL_THRESHOLDS.players} 以上、关注新增 ${GAME_SIGNAL_THRESHOLDS.followers} 以上、B 站相关视频总播放 ${GAME_SIGNAL_THRESHOLDS.bilibili} 以上、被 ${GAME_SIGNAL_THRESHOLDS.media} 家以上媒体当作主角报道（${GAME_PORTAL_NAMES.join('、')}合起来算一家），任意一路达标即上榜。current 是当前热点（按讨论度排序），recent 是近 ${GAME_RECENT_DAYS} 天上过榜的。withinDays 只看未发售或在这么多天内发售的新作（默认 90，0 表示不限），onlyNew 只看首次上榜 7 天内的`,
      inputSchema: {
        withinDays: z.number().int().min(0).max(3650).default(90),
        onlyNew: z.boolean().default(false),
      },
      annotations: readOnly,
    },
    async ({ withinDays, onlyNew }) =>
      json(await queries.indieGames(withinDays === 0 ? null : withinDays, onlyNew)),
  );

  server.registerTool(
    'get_indie_game',
    {
      title: '独立游戏详情',
      description: '一款独立游戏的 Steam 信息、近两周的同时在线和关注数采样、提到它的条目',
      inputSchema: { id: z.number().int().positive() },
      annotations: readOnly,
    },
    async ({ id }) => json((await queries.indieGame(id)) ?? { error: `没有 id 为 ${id} 的游戏` }),
  );

  server.registerTool(
    'list_mobile_game_revenue',
    {
      title: '手游收入榜',
      description:
        'iOS 中国区游戏畅销榜上的游戏按估算的国内手游收入（元，iOS 加安卓）排名，附每款游戏近 30 天每天的估算和当前畅销榜名次。收入是按畅销榜名次推算的估计值，误差较大，不是公司披露的数。没有估算数据时只返回畅销榜',
      inputSchema: {
        period: z
          .string()
          .regex(/^(yesterday|month|last_month|\d{4}-\d{2})$/)
          .optional()
          .describe(
            'yesterday 昨日，month 本月至今（默认），last_month 上月，或 YYYY-MM 指定过去 12 个月里的某个整月',
          ),
      },
      annotations: readOnly,
    },
    async ({ period }) => json(await queries.mobileRevenue(period)),
  );

  server.registerTool(
    'list_oss_projects',
    {
      title: '开源项目',
      description: `GitHub 上和 AI、游戏相关的开源项目，按近 7 天新增星数或总星数排，附中文简介和类别。资源合集、教程不收。类别：${OSS_CATEGORIES.map((slug) => `${slug}（${OSS_CATEGORY_LABELS[slug]}）`).join('、')}`,
      inputSchema: {
        category: z.enum(OSS_CATEGORIES).optional().describe('只看一个类别；不写是全部'),
        sort: z
          .enum(['growth', 'stars'])
          .optional()
          .describe('growth 按近 7 天新增星数（默认），stars 按总星数（只算一年内还有提交的）'),
        limit: z.number().int().min(1).max(100).optional().describe('返回多少个，默认 50'),
      },
      annotations: readOnly,
    },
    async ({ category, sort, limit }) => json(await queries.ossProjects({ category, sort, limit })),
  );

  server.registerTool(
    'get_mobile_game_revenue',
    {
      title: '手游收入明细',
      description:
        '一款手游近 12 个月每天的收入估算、每月合计和当月收入榜名次，以及 iOS 畅销榜名次的历史。appId 是 App Store 的 id（list_mobile_game_revenue 返回的 appId）。收入是按畅销榜名次推算的估计值，误差较大，不是公司披露的数',
      inputSchema: { appId: z.string().regex(/^\d{1,12}$/) },
      annotations: readOnly,
    },
    async ({ appId }) =>
      json((await queries.mobileGame(appId)) ?? { error: `没有 App Store id 为 ${appId} 的游戏` }),
  );

  server.registerTool(
    'list_earnings',
    {
      title: '财报',
      description:
        '游戏和 AI 相关上市公司最近一年的财报（营收、净利润、重点业务收入和同比，金额是原币种的元），以及还没披露的财报定在哪天。重点业务收入是每家公司单独看的分部，如游戏业务、数据中心、云业务。某一份财报的要点和原文用 get_earnings_report',
      inputSchema: {
        domain: DomainSlug.optional().describe('只看某个领域的公司，如 ai、game；不写是全部'),
      },
      annotations: readOnly,
    },
    async ({ domain }) => json(await queries.earnings(domain)),
  );

  server.registerTool(
    'list_license_batches',
    {
      title: '版号',
      description: '国家新闻出版署最近一年的游戏审批批次（国产、进口、变更）和每批过审的数量',
      annotations: readOnly,
    },
    async () => json(await queries.licenseBatches()),
  );

  server.registerTool(
    'get_earnings_report',
    {
      title: '财报详情',
      description:
        '一份财报的核心数字、中文要点、各交易所的原文链接和相关事件。数字由模型从原文读出，并核对过在原文里出现',
      inputSchema: { id: z.number().int().positive() },
      annotations: readOnly,
    },
    async ({ id }) =>
      json((await queries.earningsReport(id)) ?? { error: `没有 id 为 ${id} 的财报` }),
  );

  extend?.(server);
  return server;
}

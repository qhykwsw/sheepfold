import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getMiniGameCharts, getMiniGameDetail, type Database } from '@sheepfold/db';
import {
  COLUMN_PATHS,
  GRAVITY_RANK_URLS,
  MINI_GAME_CHART_KEYS,
  MINI_GAME_PLATFORM_LABELS,
  MINI_GAME_PLATFORMS,
  type MiniGameChart,
  miniGameChartName,
  miniGamePath,
  type MiniGamePlatform,
} from '@sheepfold/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { json, readOnly } from './mcp-result';

const SOURCE_NOTE =
  'TapTap 的名次取自 TapTap 的榜单，只留即点即玩的小游戏：position 是在列出的小游戏里排第几，rank 是在整个榜上的名次；微信、抖音是官方榜单前 20，经引力引擎（https://rank.gravity-engine.com/）整理。列表是每个榜最近一次抓到的；详情里画走势的名次，TapTap 取一天里最好的';

export function createMiniGameQueries(db: Database, link: (path: string) => string) {
  const gameLink = (id: number) => link(miniGamePath(id));
  return {
    async list(options: { platform?: MiniGamePlatform; chart?: MiniGameChart; limit?: number }) {
      const charts = await getMiniGameCharts(db);
      const shown = charts.filter(
        (chart) =>
          (!options.platform || chart.platform === options.platform) &&
          (!options.chart || chart.chart === options.chart),
      );
      return {
        note: SOURCE_NOTE,
        charts: shown.map((chart) => ({
          chart: chart.chart,
          name: miniGameChartName(chart.chart),
          platform: chart.platform,
          day: chart.day,
          games: chart.games
            .slice(0, options.limit ?? 100)
            .map((game) => ({ ...game, link: gameLink(game.gameId) })),
        })),
        source: GRAVITY_RANK_URLS,
        link: link(COLUMN_PATHS.miniGames),
      };
    },

    async detail(id: number) {
      const detail = await getMiniGameDetail(db, id, new Date());
      if (!detail) return null;
      return {
        ...detail,
        game: { ...detail.game, link: gameLink(id) },
        ranks: detail.ranks.map((row) => ({ ...row, name: miniGameChartName(row.chart) })),
        note: SOURCE_NOTE,
      };
    },
  };
}

export type MiniGameQueries = ReturnType<typeof createMiniGameQueries>;

const CHART_LIST = MINI_GAME_CHART_KEYS.map((chart) => `${chart}（${miniGameChartName(chart)}）`);
const Platform = z.enum(MINI_GAME_PLATFORMS);
const Chart = z.enum(MINI_GAME_CHART_KEYS as [MiniGameChart, ...MiniGameChart[]]);

export function registerMiniGameTools(server: McpServer, queries: MiniGameQueries): void {
  server.registerTool(
    'list_mini_games',
    {
      title: '小游戏',
      description: `TapTap、微信、抖音上即点即玩的小游戏在各榜最近一天的名次，previousRank 是前一天的名次（null 是新上榜）。aiMade 是用 TapTap 制造（AI 工具）做的，iconUrl 是平台上的图标地址。榜单：${CHART_LIST.join('、')}`,
      inputSchema: {
        platform: Platform.optional().describe(
          `只看一个平台：${MINI_GAME_PLATFORMS.map((p) => `${p}（${MINI_GAME_PLATFORM_LABELS[p]}）`).join('、')}`,
        ),
        chart: Chart.optional().describe('只看一个榜'),
        limit: z.number().int().min(1).max(150).optional().describe('每个榜最多返回几款，默认 100'),
      },
      annotations: readOnly,
    },
    async ({ platform, chart, limit }) => json(await queries.list({ platform, chart, limit })),
  );

  server.registerTool(
    'get_mini_game',
    {
      title: '小游戏详情',
      description:
        '一款小游戏的图标、在各平台的条目（开发商、标签、首发日期、平台链接）、最近 60 天各榜的名次，以及 TapTap 每天的关注数、评价数和评分',
      inputSchema: { id: z.number().int().positive() },
      annotations: readOnly,
    },
    async ({ id }) => json((await queries.detail(id)) ?? { error: `没有 id 为 ${id} 的小游戏` }),
  );
}

export function registerMiniGameRoutes(app: FastifyInstance, queries: MiniGameQueries): void {
  app.get('/api/columns/mini-games', async (request) => {
    const { platform, chart, limit } = z
      .object({
        platform: Platform.optional(),
        chart: Chart.optional(),
        limit: z.coerce.number().int().min(1).max(150).optional(),
      })
      .parse(request.query);
    return queries.list({ platform, chart, limit });
  });
  app.get('/api/columns/mini-games/:id', async (request, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const detail = await queries.detail(id);
    if (!detail) {
      reply.status(404);
      return { error: '不存在' };
    }
    return detail;
  });
}

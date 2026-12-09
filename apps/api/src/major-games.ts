import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Database } from '@sheepfold/db';
import {
  GAME_RECENT_DAYS,
  MAJOR_GAME_SIGNAL_THRESHOLDS,
  parseReleaseWindow,
} from '@sheepfold/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getColumnGame, listColumnGames } from './games';
import { json, readOnly } from './mcp-result';

export function createMajorGameQueries(db: Database, siteUrl: string) {
  const link = (path: string) => new URL(path, siteUrl).toString();
  return {
    list: (window: number | null, onlyNew: boolean) =>
      listColumnGames(db, link, 'major', window, onlyNew),
    detail: (id: number) => getColumnGame(db, link, 'major', id),
  };
}

export type MajorGameQueries = ReturnType<typeof createMajorGameQueries>;

export function registerMajorGameRoutes(app: FastifyInstance, queries: MajorGameQueries): void {
  app.get('/api/columns/major-games', async (request) => {
    const { within, new: onlyNew } = z
      .object({ within: z.string().optional(), new: z.enum(['0', '1']).optional() })
      .parse(request.query);
    return queries.list(parseReleaseWindow(within), onlyNew === '1');
  });
  app.get('/api/columns/major-games/:id', async (request, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const detail = await queries.detail(id);
    if (!detail) {
      reply.status(404);
      return { error: '不存在' };
    }
    return detail;
  });
}

export function registerMajorGameTools(server: McpServer, queries: MajorGameQueries): void {
  const t = MAJOR_GAME_SIGNAL_THRESHOLDS;
  server.registerTool(
    'list_major_games',
    {
      title: '大厂游戏',
      description: `最近讨论度高的大厂游戏（开发商或发行商是上一财年收入 10 亿美元以上的游戏公司或它控股的工作室、发行品牌）：最近 30 天里 Steam 峰值在线 ${t.players} 以上，或被 ${t.media} 家以上媒体当作主角报道，即上榜。current 是当前热点（按讨论度排序），recent 是近 ${GAME_RECENT_DAYS} 天上过榜的；studio 写命中的大厂，如"发行商属于腾讯"。withinDays 只看未发售或在这么多天内发售的新作（默认 90，0 表示不限），onlyNew 只看首次上榜 7 天内的`,
      inputSchema: {
        withinDays: z.number().int().min(0).max(3650).default(90),
        onlyNew: z.boolean().default(false),
      },
      annotations: readOnly,
    },
    async ({ withinDays, onlyNew }) =>
      json(await queries.list(withinDays === 0 ? null : withinDays, onlyNew)),
  );

  server.registerTool(
    'get_major_game',
    {
      title: '大厂游戏详情',
      description: '一款大厂游戏的 Steam 信息、近两周的同时在线采样、提到它的条目',
      inputSchema: { id: z.number().int().positive() },
      annotations: readOnly,
    },
    async ({ id }) => json((await queries.detail(id)) ?? { error: `没有 id 为 ${id} 的大厂游戏` }),
  );
}

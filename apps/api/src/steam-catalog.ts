import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  getSteamAppDetail,
  listSteamTags,
  searchSteamApps,
  STEAM_SEARCH_SORTS,
  type Database,
} from '@sheepfold/db';
import { shanghaiDay, shiftDay, steamStoreUrl } from '@sheepfold/domain';
import { z } from 'zod';
import { json, readOnly } from './mcp-result';

const SOURCE_NOTE =
  '数据来自 Steam 商店的公开信息，以国区为准，每天凌晨全量更新一次，评测数和价格是抓取当天的值。本站与 Valve 无关，也未获得 Valve 认可。';

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const yuan = (cents: number | null) => (cents === null ? null : cents / 100);

interface SteamAppRow {
  appId: number;
  priceCny: number | null;
  priceUsd: number | null;
}

function present<T extends SteamAppRow>(row: T) {
  return {
    ...row,
    priceCny: yuan(row.priceCny),
    priceUsd: yuan(row.priceUsd),
    storeUrl: steamStoreUrl(row.appId),
  };
}

export function registerSteamCatalogTools(server: McpServer, db: Database): void {
  server.registerTool(
    'search_steam_games',
    {
      title: 'Steam 游戏库搜索',
      description:
        'Steam 上全部游戏（含即将推出的，不含 DLC、软件和 Demo）里按名字、开发商、发行商、标签、发售时间搜索。' +
        '名字（name）是国区显示的名字，国区没上架的是英文名；priceCny 是国区现价（元，免费为 0），priceUsd 是美区现价（美元）；' +
        'reviewPositive 是好评率，评测不到 10 条时为空；cnAvailable 为 false 表示国区没上架。每款只给权重最高的 5 个标签，全部标签和历史用 get_steam_game。' +
        SOURCE_NOTE,
      inputSchema: {
        query: z
          .string()
          .max(100)
          .optional()
          .describe('游戏名的全部或一部分，中英文都行，不管大小写、全半角和标点'),
        developer: z.string().max(100).optional().describe('开发商名字里含有这段即可'),
        publisher: z.string().max(100).optional().describe('发行商名字里含有这段即可'),
        tags: z
          .array(z.string().min(1).max(30))
          .max(10)
          .optional()
          .describe('标签的中文名，须全部具备，取值见 list_steam_tags'),
        released_after: Day.optional().describe(
          '发售日（未发售的是定好的发售日）不早于这天；只有模糊时间（如"2027 年第一季度"）的不算在内',
        ),
        released_before: Day.optional().describe('发售日不晚于这天'),
        coming_soon: z.boolean().optional().describe('true 只看未发售的，false 只看已发售的'),
        min_reviews: z.number().int().min(0).optional().describe('评测数至少这么多'),
        sort: z
          .enum(STEAM_SEARCH_SORTS)
          .optional()
          .describe(
            'relevance 名字最贴合的在前（有 query 时默认），reviews 评测数从多到少（没有 query 时默认），rating 好评率从高到低，newest、oldest 按发售日',
          ),
        limit: z.number().int().min(1).max(100).default(20),
      },
      annotations: readOnly,
    },
    async (input) => {
      const rows = await searchSteamApps(db, {
        query: input.query,
        developer: input.developer,
        publisher: input.publisher,
        tags: input.tags,
        releasedFrom: input.released_after,
        releasedTo: input.released_before,
        comingSoon: input.coming_soon,
        minReviews: input.min_reviews,
        sort: input.sort,
        limit: input.limit,
      });
      return json({
        note: SOURCE_NOTE,
        games: rows.map((row) => present({ ...row, tags: row.tags.slice(0, 5) })),
      });
    },
  );

  server.registerTool(
    'get_steam_game',
    {
      title: 'Steam 游戏详情',
      description:
        'Steam 游戏库里一款游戏的全部信息：中英文名、开发商、发行商、全部标签、发售时间、抢先体验、平台、评测数和好评率、国区和美区现价、Demo 的 appid；' +
        '连同评测数、好评率、国区价格（元）和折扣的历史（变了才有一行，第一行是第一次收录时的值）和事件' +
        '（added 上架、released 发售、release_changed 发售日变动、early_access_ended 抢先体验转正式版、removed 下架）。' +
        '传 Demo 的 appid 时返回它的本体。' +
        SOURCE_NOTE,
      inputSchema: {
        app_id: z.number().int().positive().describe('Steam 的 appid，商店链接 /app/ 后面的数字'),
        history_days: z.number().int().min(1).max(3650).default(365).describe('历史取最近多少天'),
      },
      annotations: readOnly,
    },
    async ({ app_id, history_days }) => {
      const detail = await getSteamAppDetail(
        db,
        app_id,
        shiftDay(shanghaiDay(new Date()), -history_days),
      );
      if (!detail) return json({ error: `Steam 游戏库里没有 appid 为 ${app_id} 的游戏` });
      const { nameKeys: _nameKeys, updatedAt: _updatedAt, ...app } = detail.app;
      return json({
        note: SOURCE_NOTE,
        game: present(app),
        viaDemo: detail.viaDemo,
        history: detail.history.map((row) => ({ ...row, priceCny: yuan(row.priceCny) })),
        events: detail.events,
      });
    },
  );

  server.registerTool(
    'list_steam_tags',
    {
      title: 'Steam 标签',
      description:
        'Steam 游戏库里在架游戏用到的用户标签（国区的中文叫法）和带这个标签的游戏数，从多到少；search_steam_games 的 tags 取这里的名字。' +
        SOURCE_NOTE,
      annotations: readOnly,
    },
    async () => json({ note: SOURCE_NOTE, tags: await listSteamTags(db) }),
  );
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getPcPartDetail, listPcPartBoard, type Database } from '@sheepfold/db';
import {
  COLUMN_PATHS,
  PC_PART_CATEGORIES,
  PC_PART_CATEGORY_LABELS,
  PC_PART_DETAIL_DAYS,
  PC_PART_MODEL_RULES,
  PC_PART_PLATFORM_LABELS,
  PC_PART_PLATFORMS,
  PC_PART_BOARD_DAYS,
  PC_PART_STALE_DAYS,
  PC_PART_COMPARE_DAYS,
  PC_PART_TIER_LABELS,
  type PcPartCategory,
  pcPartPath,
  pcPartPriceStats,
  type PcPartTier,
  shanghaiDay,
  shiftDay,
} from '@sheepfold/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { json, readOnly } from './mcp-result';

const PRICE_NOTE = `价格来自比价插件购物党记录的京东每天的价（https://www.gwdang.com）：price 是页面价（商品页上标的京东价），finalPrice 是到手价（页面价扣掉不用凑单就能用的优惠后的单件价，没有优惠时和页面价一样）；只算京东自营卖的全新国行商品（CPU 只算盒装），只采京东，不采天猫、拼多多。每个型号跟一款商品（京东自营里，品牌的自营旗舰店优先，再挑卖得最多的），下柜后换一款时中间几天可能没有价格。型号某天的价格是那天在跟的商品有货时的到手价，listSeries 是同样口径的页面价；platforms 是各平台（现在只有 jd）最近 ${PC_PART_STALE_DAYS} 天里最新一天的到手价（day 是哪天），lowest 是各平台里最低的那个；change7、change30、change90 是到手价和 7 天前、30 天前、90 天前比的变化比例（0.12 是涨了 12%），没有可比的价格时为 null。单位是人民币元`;

const CATEGORY_LIST = PC_PART_CATEGORIES.map(
  (category) => `${category}（${PC_PART_CATEGORY_LABELS[category]}）`,
).join('、');

export function createPcPartQueries(db: Database, link: (path: string) => string) {
  const modelLink = (id: number) => link(pcPartPath(id));
  const labels = (row: { category: PcPartCategory; tier: PcPartTier }) => ({
    categoryLabel: PC_PART_CATEGORY_LABELS[row.category],
    tierLabel: PC_PART_TIER_LABELS[row.tier],
  });
  return {
    async list(options: { category?: PcPartCategory; series?: boolean }) {
      const board = await listPcPartBoard(db, new Date());
      const rows = board
        .filter((row) => !options.category || row.category === options.category)
        .sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1));
      return {
        note: PRICE_NOTE,
        rules: PC_PART_MODEL_RULES,
        models: rows.map(({ series, ...row }) => ({
          ...row,
          ...labels(row),
          ...(options.series ? { series } : {}),
          link: modelLink(row.id),
        })),
        link: link(COLUMN_PATHS.pcParts),
      };
    },

    async detail(id: number, days = PC_PART_DETAIL_DAYS) {
      const now = new Date();
      const detail = await getPcPartDetail(db, id, now);
      if (!detail) return null;
      const since = shiftDay(shanghaiDay(now), -days);
      const recent = <T extends { day: string }>(points: T[]) =>
        points.filter((point) => point.day > since);
      return {
        ...detail,
        ...labels(detail),
        series: recent(detail.series),
        listSeries: recent(detail.listSeries),
        stats: pcPartPriceStats(detail.series, detail.lowest),
        platformSeries: Object.fromEntries(
          PC_PART_PLATFORMS.map((platform) => [platform, recent(detail.platformSeries[platform])]),
        ) as typeof detail.platformSeries,
        listings: detail.listings.map((listing) => ({
          ...listing,
          platformLabel: PC_PART_PLATFORM_LABELS[listing.platform],
          prices: recent(listing.prices),
        })),
        note: PRICE_NOTE,
        link: modelLink(id),
      };
    },
  };
}

export type PcPartQueries = ReturnType<typeof createPcPartQueries>;

const Category = z.enum(PC_PART_CATEGORIES);
const Days = z.number().int().min(1).max(PC_PART_DETAIL_DAYS);

export function registerPcPartTools(server: McpServer, queries: PcPartQueries): void {
  server.registerTool(
    'list_pc_part_prices',
    {
      title: '配件行情',
      description: `电脑配件（CPU、显卡、内存、固态硬盘、机械硬盘）主力型号在京东上的当前到手价和 7 天、30 天、90 天涨跌，按品类、价位档（入门、主流、高端）排；status 为 retired 的已停采，只剩历史数据。${PRICE_NOTE}`,
      inputSchema: {
        category: Category.optional().describe(`只看一类：${CATEGORY_LIST}`),
        include_series: z
          .boolean()
          .optional()
          .describe(`带上近 ${PC_PART_BOARD_DAYS} 天每天的价，默认不带`),
      },
      annotations: readOnly,
    },
    async ({ category, include_series }) =>
      json(await queries.list({ category, series: include_series })),
  );

  server.registerTool(
    'get_pc_part',
    {
      title: '配件型号详情',
      description: `一个电脑配件型号的当前价和涨跌、每天的到手价（series；platformSeries 按平台分开，现在只有 jd）和页面价（listSeries）；stats 是近一年到手价最高、最低的一天，当前到手价低于近 ${PC_PART_COMPARE_DAYS} 天里多大比例的日子（belowShare，0.224 是 22.4%），以及最近一次 618、双11 期间最低的到手价；还有跟踪的每款商品（平台、店铺、标题、商品页链接）每天的页面价、到手价和有没有货。id 取自 list_pc_part_prices。${PRICE_NOTE}`,
      inputSchema: {
        id: z.number().int().positive(),
        days: Days.optional().describe(`返回最近多少天的价格，默认 ${PC_PART_DETAIL_DAYS}`),
      },
      annotations: readOnly,
    },
    async ({ id, days }) =>
      json((await queries.detail(id, days)) ?? { error: `没有 id 为 ${id} 的配件型号` }),
  );
}

export function registerPcPartRoutes(app: FastifyInstance, queries: PcPartQueries): void {
  app.get('/api/columns/pc-parts', async (request) => {
    const { category, series } = z
      .object({ category: Category.optional(), series: z.enum(['0', '1']).optional() })
      .parse(request.query);
    return queries.list({ category, series: series === '1' });
  });
  app.get('/api/columns/pc-parts/:id', async (request, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const { days } = z
      .object({ days: z.coerce.number().int().min(1).max(PC_PART_DETAIL_DAYS).optional() })
      .parse(request.query);
    const detail = await queries.detail(id, days);
    if (!detail) {
      reply.status(404);
      return { error: '不存在' };
    }
    return detail;
  });
}

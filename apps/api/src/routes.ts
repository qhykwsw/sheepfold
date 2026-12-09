import rateLimit from '@fastify/rate-limit';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Database } from '@sheepfold/db';
import {
  COMPETITION_KINDS,
  DomainSlug,
  OSS_CATEGORIES,
  parseReleaseWindow,
  RANKING_SOURCES,
} from '@sheepfold/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createMajorGameQueries,
  registerMajorGameRoutes,
  registerMajorGameTools,
} from './major-games';
import { createMcpServer } from './mcp';
import { createMiniGameQueries, registerMiniGameRoutes, registerMiniGameTools } from './mini-games';
import { createPcPartQueries, registerPcPartRoutes, registerPcPartTools } from './pc-parts';
import { registerSteamCatalogTools } from './steam-catalog';
import { createQueries } from './queries';

export interface RouteOptions {
  db: Database;
  siteUrl: string;
  rateLimitPerMinute: number;
  fullText: boolean;
}

const Id = z.coerce.number().int().positive();

export async function registerRoutes(app: FastifyInstance, options: RouteOptions): Promise<void> {
  const queries = createQueries(options.db, options.siteUrl, options.fullText);
  const link = (path: string) => new URL(path, options.siteUrl).toString();
  const miniGames = createMiniGameQueries(options.db, link);
  const majorGames = createMajorGameQueries(options.db, options.siteUrl);
  const pcParts = createPcPartQueries(options.db, link);

  await app.register(rateLimit, { max: options.rateLimitPerMinute, timeWindow: '1 minute' });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.status(400).send({ error: '参数不对', issues: error.issues });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(error);
    const message = error instanceof Error ? error.message : String(error);
    return reply.status(status).send({ error: status >= 500 ? '服务器出错' : message });
  });

  const checkDomain = async (domain: string | undefined) => {
    if (domain && !(await queries.domains()).some((d) => d.slug === domain)) {
      throw Object.assign(new Error(`没有这个领域：${domain}`), { statusCode: 400 });
    }
  };

  const found = <T>(value: T | null | undefined, reply: { status: (code: number) => unknown }) => {
    if (value === null || value === undefined) {
      reply.status(404);
      return { error: '不存在' };
    }
    return value;
  };

  app.get('/robots.txt', async () => 'User-agent: *\nDisallow: /\n');

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/brief', async (request, reply) => {
    const { date } = z
      .object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      })
      .parse(request.query);
    return found(await queries.brief(date), reply);
  });

  app.get('/api/domains', async () => queries.domains());

  app.get('/api/hot', async (request) => {
    const query = z
      .object({
        domain: DomainSlug.optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(request.query);
    await checkDomain(query.domain);
    return queries.hot(query);
  });

  app.get('/api/events/:id', async (request, reply) => {
    const { id } = z.object({ id: Id }).parse(request.params);
    return found(await queries.event(id), reply);
  });

  app.get('/api/feed', async (request) => {
    const query = z
      .object({
        domain: DomainSlug.optional(),
        important: z.enum(['0', '1']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(request.query);
    await checkDomain(query.domain);
    return queries.feed({
      domain: query.domain,
      importantOnly: query.important === '1',
      limit: query.limit,
    });
  });

  app.get('/api/items/:id', async (request, reply) => {
    const { id } = z.object({ id: Id }).parse(request.params);
    const { body } = z.object({ body: z.enum(['0', '1']).optional() }).parse(request.query);
    return found(await queries.item(id, body === '1'), reply);
  });

  app.get('/api/search', async (request) => {
    const { q, limit } = z
      .object({
        q: z.string().trim().min(1).max(100),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(request.query);
    return queries.search(q, limit);
  });

  app.get('/api/topics', async () => queries.topics());

  app.get('/api/topics/:id', async (request, reply) => {
    const { id } = z.object({ id: Id }).parse(request.params);
    const { days } = z
      .object({ days: z.coerce.number().int().min(7).max(180).default(90) })
      .parse(request.query);
    return found(await queries.topic(id, days), reply);
  });

  app.get('/api/columns/models', async (request, reply) => {
    const { source, arena, limit } = z
      .object({
        source: z.enum(RANKING_SOURCES).default('lmarena'),
        arena: z.string().default('text'),
        limit: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(request.query);
    return found(await queries.models(source, arena, limit), reply);
  });

  app.get('/api/columns/llm-benchmarks', async (request, reply) => {
    const { limit } = z
      .object({ limit: z.coerce.number().int().min(1).max(200).default(30) })
      .parse(request.query);
    return found(await queries.llmBenchmarks(limit), reply);
  });

  app.get('/api/columns/giveaways', async () => queries.giveaways());
  app.get('/api/columns/competitions', async (request) => {
    const { kind } = z.object({ kind: z.enum(COMPETITION_KINDS).optional() }).parse(request.query);
    return queries.competitions(kind);
  });
  app.get('/api/columns/earnings', async (request) => {
    const { domain } = z.object({ domain: DomainSlug.optional() }).parse(request.query);
    return queries.earnings(domain);
  });
  app.get('/api/columns/licenses', async () => queries.licenseBatches());
  app.get('/api/columns/mobile-revenue', async (request) => {
    const { period } = z
      .object({
        period: z
          .string()
          .regex(/^(yesterday|month|last_month|\d{4}-\d{2})$/)
          .optional(),
      })
      .parse(request.query);
    return queries.mobileRevenue(period);
  });
  app.get('/api/columns/oss', async (request) => {
    const { category, sort, limit } = z
      .object({
        category: z.enum(OSS_CATEGORIES).optional(),
        sort: z.enum(['growth', 'stars']).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      })
      .parse(request.query);
    return queries.ossProjects({ category, sort, limit });
  });
  app.get('/api/columns/mobile-revenue/:appId', async (request, reply) => {
    const { appId } = z.object({ appId: z.string().regex(/^\d{1,12}$/) }).parse(request.params);
    return found(await queries.mobileGame(appId), reply);
  });
  app.get('/api/columns/earnings/:id', async (request, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    return found(await queries.earningsReport(id), reply);
  });
  app.get('/api/columns/indie-games', async (request) => {
    const { within, new: onlyNew } = z
      .object({ within: z.string().optional(), new: z.enum(['0', '1']).optional() })
      .parse(request.query);
    return queries.indieGames(parseReleaseWindow(within), onlyNew === '1');
  });
  app.get('/api/columns/indie-games/:id', async (request, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    return found(await queries.indieGame(id), reply);
  });

  registerMiniGameRoutes(app, miniGames);
  registerMajorGameRoutes(app, majorGames);
  registerPcPartRoutes(app, pcParts);

  app.post('/mcp', async (request, reply) => {
    const server = createMcpServer(queries, options.fullText, (mcp) => {
      registerMiniGameTools(mcp, miniGames);
      registerMajorGameTools(mcp, majorGames);
      registerPcPartTools(mcp, pcParts);
      registerSteamCatalogTools(mcp, options.db);
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    reply.hijack();
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });

  const notAllowed = async (_request: unknown, reply: { status: (code: number) => unknown }) => {
    reply.status(405);
    return { error: 'MCP 服务是无状态的，只接受 POST' };
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}

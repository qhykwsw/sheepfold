// Vercel 把根目录和 src/ 下第一个直接 import fastify 的 app、index、server 文件当入口，这两处不要再放同名文件
import { createDb, requireEnv } from '@sheepfold/db';
import Fastify from 'fastify';
import { registerRoutes } from './routes';

const { db, close } = createDb(requireEnv('DATABASE_URL'), {
  max: Number(process.env.DATABASE_POOL_MAX) || 10,
});
const app = Fastify({ logger: true, trustProxy: process.env.API_TRUST_PROXY === '1' });
await registerRoutes(app, {
  db,
  siteUrl: process.env.SITE_URL || 'http://127.0.0.1:3000',
  rateLimitPerMinute: Number(process.env.API_RATE_LIMIT_PER_MINUTE) || 60,
  fullText: process.env.SHEEPFOLD_FULL_TEXT !== '0',
});

async function shutdown() {
  await app.close();
  await close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

// 不在顶层等 listen：Vercel 加载入口时会接管 listen，等模块执行完才自己起服务，等它就永远加载不完
app
  .listen({
    host: process.env.API_HOST || '127.0.0.1',
    port: Number(process.env.API_PORT) || 3200,
  })
  .catch((error: unknown) => {
    app.log.error(error);
    process.exit(1);
  });

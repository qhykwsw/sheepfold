import { createDb, interruptRunningRuns, recordLlmCall, requireEnv } from '@sheepfold/db';
import { chatgptFile, gatewayKeyFile, llmFromEnv } from '@sheepfold/llm';
import { pruneSchedules, SCHEDULES, startQueue } from '@sheepfold/queue';
import { createHostThrottle } from '@sheepfold/sources';
import { pino } from 'pino';
import { readDemoConfig } from './demo';
import { registerColumns } from './jobs/columns';
import { scheduleRecorder, type WorkerContext } from './jobs/context';
import { registerDemoSync } from './jobs/demo';
import { registerEvents } from './jobs/events';
import { CONCURRENCY, registerIngest } from './jobs/ingest';
import { loadPrivateWorker } from './private';

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  ...(process.stdout.isTTY ? { transport: { target: 'pino-pretty' } } : {}),
});

const databaseUrl = requireEnv('DATABASE_URL');
const demoConfig = readDemoConfig(process.env);

const { db, pool, close: closeDb } = createDb(databaseUrl, { max: 20 });
const interrupted = await interruptRunningRuns(db, new Date());
if (interrupted > 0) logger.warn({ interrupted }, '上次退出时有未完成的抓取，已标记为中断');
const boss = await startQueue(databaseUrl, 'worker', (error) =>
  logger.error({ err: error }, '任务队列出错'),
);

const llm = await llmFromEnv((call) =>
  recordLlmCall(db, call).catch((err: unknown) => logger.error({ err }, 'LLM 调用记录失败')),
);
if (llm) {
  logger.info({ chatgpt: Boolean(chatgptFile()), model: llm.chatModel }, 'LLM 已配置');
} else {
  logger.warn(
    { keyFile: gatewayKeyFile() },
    '没有配 LLM（没登录 ChatGPT，也没有网关密钥），条目只做正文提取，不做分析、翻译、向量化和聚合',
  );
}

const privateWorker = await loadPrivateWorker();
logger.info({ private: Boolean(privateWorker) }, privateWorker ? '已载入私有部分' : '没有私有部分');

const recorder = scheduleRecorder(boss);
const ctx: WorkerContext = {
  db,
  pool,
  boss,
  logger,
  llm,
  fetchCtx: {
    rsshubBaseUrl: requireEnv('RSSHUB_BASE_URL'),
    wechatRssBaseUrl: process.env.WECHAT_RSS_BASE_URL || undefined,
    throttle: createHostThrottle(),
    contactEmail: process.env.SEC_CONTACT_EMAIL || undefined,
  },
  taptap: privateWorker?.taptap ?? null,
  schedule: recorder.schedule,
};

const stages = await registerIngest(ctx);
await registerColumns(ctx);
await registerEvents(ctx, { demoSync: Boolean(demoConfig) });
if (demoConfig) await registerDemoSync(ctx, demoConfig);

// 不撤的话，没配凭证、改名或改走别的队列后留下的旧定时到点照样投递
const workerQueues = Object.values(SCHEDULES)
  .filter((schedule) => schedule.runner === 'worker')
  .map((schedule) => schedule.queue);
const removed = await pruneSchedules(boss, workerQueues, recorder.applied);
if (removed.length > 0) logger.info({ removed }, '已撤掉不再注册的定时任务');
logger.info({ concurrency: CONCURRENCY, stages }, 'worker 已启动');

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, '正在停止 worker');
  await boss.stop({ graceful: true, timeout: 30_000 });
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

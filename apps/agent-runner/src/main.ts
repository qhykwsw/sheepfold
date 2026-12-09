import {
  createDb,
  interruptRunningAgentRuns,
  listSourcesNeedingRepair,
  requireEnv,
} from '@sheepfold/db';
import { AgentTask, REPAIR_COOLDOWN_HOURS, shanghaiDay } from '@sheepfold/domain';
import { gatewayModels, requireGatewayKey } from '@sheepfold/llm';
import {
  AGENT_TASK_EXPIRE_SECONDS,
  applySchedule,
  enqueueAgentTask,
  enqueueFetch,
  pruneSchedules,
  QUEUES,
  SCHEDULES,
  startQueue,
  type Schedule,
} from '@sheepfold/queue';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { createDshExecutor } from './dsh';
import { decideBrowse, pcPartsNeedAgent } from './pc-parts';
import { loadPrivateRunner } from './private';
import { runAgentTask, type RunnerDeps } from './runner';
import { selectTrendTopics } from './trends';
import { createGitWorkspace } from './workspace';

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  ...(process.stdout.isTTY ? { transport: { target: 'pino-pretty' } } : {}),
});

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const databaseUrl = requireEnv('DATABASE_URL');
await requireGatewayKey();

// 部署脚本拿它判断要不要重启；不能用部署前后的提交比，运行机上可能先拉过代码，agent 也会合并推送
try {
  const rev = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();
  writeFileSync(join(repoRoot, '.agent-runner-rev'), `${rev}\n`);
} catch (error) {
  logger.warn({ err: error }, '记不下 agent-runner 的版本，下次部署会照样重启它');
}

const { db, close: closeDb } = createDb(databaseUrl, { max: 4 });
const interrupted = await interruptRunningAgentRuns(db, new Date());
if (interrupted > 0) logger.warn({ interrupted }, '上次退出时有未完成的 agent 运行，已标记为失败');

const boss = await startQueue(databaseUrl, 'agent', (error) =>
  logger.error({ err: error }, '任务队列出错'),
);

const model = process.env.AGENT_MODEL || gatewayModels().chatModel;

const privateRunner = await loadPrivateRunner();
logger.info({ private: Boolean(privateRunner) }, privateRunner ? '已载入私有部分' : '没有私有部分');
if (privateRunner) {
  try {
    const rev = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: join(repoRoot, 'private'),
      encoding: 'utf8',
    }).trim();
    writeFileSync(join(repoRoot, 'private/.agent-runner-rev'), `${rev}\n`);
  } catch (error) {
    logger.warn({ err: error }, '记不下私有部分的版本，下次部署会重启一次');
  }
}

const deps: RunnerDeps = {
  db,
  logger,
  repoRoot,
  privateRunner,
  executor: createDshExecutor({
    model,
    baseUrl: requireEnv('AGENT_BASE_URL'),
    // 每次起 dsh 前重新取，密钥轮换后不用重启
    apiKey: () => requireGatewayKey(),
    gatewayBaseUrl: process.env.LLM_BASE_URL || undefined,
  }),
  workspace: createGitWorkspace(repoRoot),
  refetch: async (sourceId) => {
    await enqueueFetch(boss, { sourceId, trigger: 'agent' });
  },
};

let running: AgentTask | null = null;
await boss.work(QUEUES.agentTask, { localConcurrency: 1 }, async ([job]) => {
  if (!job) return;
  running = AgentTask.parse(job.data);
  try {
    await runAgentTask(deps, running);
  } finally {
    running = null;
  }
});

await boss.work(QUEUES.agentSweep, async () => {
  for (const slug of await listSourcesNeedingRepair(db, new Date(), REPAIR_COOLDOWN_HOURS)) {
    if (await enqueueAgentTask(boss, { kind: 'repair_source', slug })) {
      logger.info({ slug }, '已为失效信源排修复任务');
    }
  }
});

await boss.work(QUEUES.pcPartSweep, async () => {
  const reason = await pcPartsNeedAgent(db, new Date());
  if (reason && (await enqueueAgentTask(boss, { kind: 'maintain_pc_parts' }))) {
    logger.info({ reason }, '已排配件型号维护任务');
  }
});

// 不该开时不起 agent 运行，免得 Agent 记录里全是空跑
await boss.work(QUEUES.pcPartBrowse, { localConcurrency: 1 }, async () => {
  if (!privateRunner) return;
  const { decision } = await decideBrowse(db, new Date());
  if (decision.action === 'idle') {
    logger.debug({ reason: decision.reason }, '截图式采价不开场');
    return;
  }
  await runAgentTask(deps, { kind: 'browse_pc_parts' }, { scheduled: true });
});

await boss.work(QUEUES.trendSweep, async () => {
  for (const task of await selectTrendTopics(db, shanghaiDay(new Date()))) {
    if (await enqueueAgentTask(boss, { kind: 'write_trend', ...task })) {
      logger.info(task, '已排趋势解读任务');
    }
  }
});

const webTools = Boolean(process.env.WEB_TOOLS_BASE_URL);
const schedules: Schedule[] = [
  SCHEDULES.agentSweep,
  SCHEDULES.maintainTopics,
  SCHEDULES.reviewEvents,
  SCHEDULES.trendSweep,
  ...(webTools ? [SCHEDULES.findCompetitions, SCHEDULES.pcPartSweep] : []),
  ...(privateRunner ? [SCHEDULES.pcPartBrowse] : []),
];
for (const schedule of schedules) await applySchedule(boss, schedule);
const agentQueues = Object.values(SCHEDULES)
  .filter((schedule) => schedule.runner === 'agent')
  .map((schedule) => schedule.queue);
const removed = await pruneSchedules(boss, agentQueues, schedules);
if (removed.length > 0) logger.info({ removed }, '已撤掉不再注册的定时任务');
logger.info(
  { repoRoot, executor: deps.executor.name, model: deps.executor.model },
  'agent-runner 已启动',
);

// systemd 只给这个进程发 SIGTERM（KillMode=mixed），dsh 子进程收不到，会照常跑完
let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  if (running) {
    logger.info({ signal, task: running }, '正在停止 agent-runner，等手上的 agent 任务跑完');
  } else {
    logger.info({ signal }, '正在停止 agent-runner');
  }
  await boss.stop({ graceful: true, timeout: AGENT_TASK_EXPIRE_SECONDS * 1000 });
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

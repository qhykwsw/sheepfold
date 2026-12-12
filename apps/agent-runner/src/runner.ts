import {
  findSourceBySlug,
  getSourceWithConfig,
  listAgentActions,
  listDomains,
  startAgentRun,
  updateAgentRun,
  type Database,
} from '@sheepfold/db';
import {
  AGENT_TIMEOUT_MINUTES,
  AgentReport,
  agentTaskSubject,
  shanghaiDay,
  shiftDay,
  type AgentTask,
  type AgentTaskKind,
} from '@sheepfold/domain';
import { parseModelJson } from '@sheepfold/llm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Logger } from 'pino';
import type { Executor } from './codex';
import { DEFAULT_REVIEW_HOURS } from './events';
import {
  findCompetitionsPrompt,
  maintainPcPartsPrompt,
  maintainTopicsPrompt,
  repairCodeSourcePrompt,
  repairConfigSourcePrompt,
  reviewEventsPrompt,
  writeTrendPrompt,
} from './prompts';
import { AGENT_MODELS } from './models';
import type { PrivateRunner } from './private';
import type { CodeWorkspace } from './workspace';

const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

const LOG_LIMIT = 40_000;

export interface RunnerDeps {
  db: Database;
  logger: Logger;
  executor: Executor;
  repoRoot: string;
  workspace: CodeWorkspace;
  refetch: (sourceId: number) => Promise<void>;
  privateRunner?: PrivateRunner | null;
  now?: () => Date;
}

interface Outcome {
  outcome: string;
  summary: string;
  branch?: string | null;
}

export function parseReport(message: string): AgentReport {
  const json = message.match(/\{[\s\S]*\}/)?.[0];
  if (json) {
    try {
      const parsed = AgentReport.safeParse(parseModelJson(json));
      if (parsed.success) return parsed.data;
    } catch {
      // 落到下面
    }
  }
  return { outcome: 'unknown', summary: message.slice(0, 2_000) };
}

export async function runAgentTask(
  deps: RunnerDeps,
  task: AgentTask,
  options: { scheduled?: boolean } = {},
): Promise<number> {
  const now = deps.now ?? (() => new Date());
  const runId = await startAgentRun(deps.db, {
    kind: task.kind,
    subject: agentTaskSubject(task),
    executor: deps.executor.name,
    model: AGENT_MODELS[task.kind].model,
    startedAt: now(),
  });
  const log: string[] = [];
  try {
    const result = await dispatch(deps, task, runId, log, options);
    await updateAgentRun(deps.db, runId, {
      status: 'succeeded',
      outcome: result.outcome,
      summary: result.summary,
      branch: result.branch ?? null,
      log: log.join('\n').slice(-LOG_LIMIT),
      finishedAt: now(),
    });
    deps.logger.info({ runId, task, outcome: result.outcome }, 'agent 任务完成');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.logger.error({ runId, task, err: error }, 'agent 任务失败');
    const failed = { status: 'failed' as const, error: message.slice(0, 2_000), finishedAt: now() };
    // 连执行记录一起写不进去时，至少把状态改掉，不然这次运行一直显示进行中
    await updateAgentRun(deps.db, runId, {
      ...failed,
      log: log.join('\n').slice(-LOG_LIMIT),
    }).catch(() => updateAgentRun(deps.db, runId, failed));
  }
  return runId;
}

async function dispatch(
  deps: RunnerDeps,
  task: AgentTask,
  runId: number,
  log: string[],
  options: { scheduled?: boolean },
): Promise<Outcome> {
  const cli = join(deps.repoRoot, 'bin/sheepfold');
  switch (task.kind) {
    case 'repair_source':
      return repairSource(deps, task.slug, runId, log);
    case 'review_events':
      return executeInScratch(deps, runId, log, {
        prompt: reviewEventsPrompt(task.hours ?? DEFAULT_REVIEW_HOURS, cli),
        kind: 'review_events',
      });
    case 'maintain_topics':
      return executeInScratch(deps, runId, log, {
        prompt: maintainTopicsPrompt(await listDomains(deps.db), cli),
        kind: 'maintain_topics',
      });
    case 'write_trend':
      return executeInScratch(deps, runId, log, {
        prompt: writeTrendPrompt(task.topicId, task.weekStart, shiftDay(task.weekStart, 6), cli),
        kind: 'write_trend',
      });
    case 'find_competitions': {
      const today = shanghaiDay(deps.now?.() ?? new Date());
      return executeInScratch(deps, runId, log, {
        prompt: findCompetitionsPrompt(today, shiftDay(today, -7), cli, task.clues),
        kind: 'find_competitions',
      });
    }
    case 'browse_pc_parts':
      if (!deps.privateRunner) {
        throw new Error('截图式采价在私有部分，这里没有检出 private/，开不了场');
      }
      return deps.privateRunner.runPcPartBrowse(deps, runId, log, {
        manual: !options.scheduled,
        limit: task.limit,
        request: task.request,
      });
    case 'maintain_pc_parts': {
      const today = shanghaiDay(deps.now?.() ?? new Date());
      return executeInScratch(deps, runId, log, {
        prompt: maintainPcPartsPrompt(today, shiftDay(today, -7), cli, isSunday(today)),
        kind: 'maintain_pc_parts',
      });
    }
  }
}

async function executeInScratch(
  deps: RunnerDeps,
  runId: number,
  log: string[],
  input: { kind: AgentTaskKind; prompt: string },
): Promise<Outcome> {
  const dir = await mkdtemp(join(tmpdir(), 'sheepfold-agent-'));
  try {
    return await execute(deps, runId, log, { cwd: dir, ...input });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function execute(
  deps: RunnerDeps,
  runId: number,
  log: string[],
  input: { kind: AgentTaskKind; cwd: string; prompt: string },
): Promise<Outcome> {
  const minutes = AGENT_TIMEOUT_MINUTES[input.kind];
  const result = await deps.executor.execute({
    ...AGENT_MODELS[input.kind],
    cwd: input.cwd,
    prompt: input.prompt,
    timeoutMs: minutes * 60_000,
    env: { SHEEPFOLD_AGENT_RUN_ID: String(runId) },
  });
  log.push(result.log);
  await updateAgentRun(deps.db, runId, { tokens: result.tokens });
  if (!result.lastMessage) {
    throw new Error(
      result.timedOut
        ? `agent 跑满 ${minutes} 分钟时限被结束，没写汇报`
        : `agent 没有给出结果（退出码 ${result.exitCode ?? '?'}）`,
    );
  }
  return parseReport(result.lastMessage);
}

async function repairSource(
  deps: RunnerDeps,
  slug: string,
  runId: number,
  log: string[],
): Promise<Outcome> {
  const source = await findSourceBySlug(deps.db, slug);
  if (!source) throw new Error(`没有 slug 为 ${slug} 的信源`);
  const spec = (await getSourceWithConfig(deps.db, source.id))?.config?.spec;
  if (!spec) throw new Error(`${slug} 没有当前配置`);

  if (spec.kind !== 'code') {
    const report = await executeInScratch(deps, runId, log, {
      prompt: repairConfigSourcePrompt(
        slug,
        join(deps.repoRoot, 'bin/sheepfold'),
        join(deps.repoRoot, 'packages/domain/src/source.ts'),
      ),
      kind: 'repair_source',
    });
    const actions = await listAgentActions(deps.db, runId);
    if (actions.some((a) => a.action === 'source.apply')) await deps.refetch(source.id);
    return report;
  }

  const stamp = (deps.now?.() ?? new Date()).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const branch = `agent/repair-${slug}-${stamp}`;
  const dir = await deps.workspace.create(branch);
  let keepBranch = false;
  try {
    const report = await execute(deps, runId, log, {
      cwd: dir,
      prompt: repairCodeSourcePrompt(slug, spec.adapter, branch),
      kind: 'repair_source',
    });
    const applied = (await listAgentActions(deps.db, runId)).some(
      (a) => a.action === 'source.apply',
    );
    if (applied) await deps.refetch(source.id);
    if (!(await deps.workspace.hasChanges(dir))) return { ...report, branch: null };

    const verified = await deps.workspace.verify(dir, slug);
    log.push('', '# runner 校验', verified.log);
    keepBranch = true;
    if (!verified.ok) {
      return {
        outcome: 'not_fixed',
        summary: `${report.summary}\n（runner 校验未通过，改动留在分支 ${branch}）`,
        branch,
      };
    }
    await deps.workspace.commit(dir, `agent：修复信源 ${slug}\n\n${report.summary}`);
    const merged = await deps.workspace.merge(branch);
    if (merged !== 'merged') {
      return {
        outcome: 'needs_merge',
        summary: `${report.summary}\n（已提交到分支 ${branch}，${merged === 'main_dirty' ? '主仓库有未提交的改动' : '合并有冲突'}，等开发者合并）`,
        branch,
      };
    }
    keepBranch = false;
    await deps.workspace.deploy();
    await deps.refetch(source.id);
    return { ...report, summary: `${report.summary}\n（已合并到主分支并重建 worker）`, branch };
  } finally {
    await deps.workspace.remove(dir, branch, keepBranch);
  }
}

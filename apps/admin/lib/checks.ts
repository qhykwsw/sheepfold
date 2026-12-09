import {
  DEMO_SYNC_STALE_HOURS,
  getGatewayHealth,
  getPipelineBacklog,
  listLatestAgentRunByKind,
  listSourceHealth,
  type Database,
} from '@sheepfold/db';
import { AGENT_TASK_LABELS } from '@sheepfold/domain';
import { loadColumnStatuses, type ColumnStatus } from './columns';
import { getDemoSyncStatus } from './demo-sync';
import { clock, dayOf, stamp } from './format';
import { loadLogins, type Logins } from './logins';
import { resolveClock, type Clock } from './now';
import type { Tone } from './tone';

export type NavKey =
  | 'overview'
  | 'sources'
  | 'runs'
  | 'pipeline'
  | 'agent'
  | 'competitions'
  | 'pc-parts'
  | 'columns'
  | 'login';

export type Badges = Partial<Record<NavKey, string>>;

export interface Check {
  key: string;
  label: string;
  tone: Tone;
  text: string;
  action: string;
  href?: string;
}

export interface Health {
  clock: Clock;
  checks: Check[];
  badges: Badges;
  columns: ColumnStatus[];
  logins: Logins;
  backlog: Awaited<ReturnType<typeof getPipelineBacklog>>;
}

const FETCH_WARN_MINUTES = 30;
const FETCH_BAD_MINUTES = 90;

const minutesSince = (date: Date, now: Date) =>
  Math.round((now.getTime() - date.getTime()) / 60_000);

export async function loadHealth(db: Database, given?: Clock): Promise<Health> {
  const time = given ?? (await resolveClock(db));
  const { now } = time;
  const today = dayOf(now);
  const [sources, backlog, gateway, agentLatest, demo, columns, logins] = await Promise.all([
    listSourceHealth(db),
    getPipelineBacklog(db, now),
    getGatewayHealth(db, now),
    listLatestAgentRunByKind(db),
    getDemoSyncStatus(now),
    loadColumnStatuses(db, now),
    loadLogins(db, now),
  ]);
  const checks: Check[] = [];

  const fetchMinutes = time.fetchAt ? minutesSince(time.fetchAt, now) : null;
  checks.push({
    key: 'fetch',
    label: '抓取',
    href: '/runs',
    tone:
      fetchMinutes === null
        ? 'unknown'
        : fetchMinutes > FETCH_BAD_MINUTES
          ? 'bad'
          : fetchMinutes > FETCH_WARN_MINUTES
            ? 'warn'
            : 'ok',
    text:
      fetchMinutes === null
        ? '还没有抓取记录'
        : fetchMinutes > FETCH_WARN_MINUTES
          ? `已经 ${fetchMinutes} 分钟没有开始新的抓取，worker 可能停了`
          : `最近一次抓取在 ${clock(time.fetchAt!)}`,
    action: '在运行机上看 docker compose logs worker',
  });

  const enabled = sources.filter((row) => row.enabled);
  const broken = enabled.filter((row) => row.health === 'broken');
  const failing = enabled.filter((row) => row.health === 'failing');
  checks.push({
    key: 'sources',
    label: '信源',
    href: broken.length > 0 ? '/sources?health=broken' : '/sources?health=failing',
    tone: broken.length > 0 ? 'bad' : failing.length > 0 ? 'warn' : 'ok',
    text:
      broken.length > 0
        ? `${broken.length} 个失效：${broken.map((row) => row.name).join('、')}`
        : failing.length > 0
          ? `${failing.map((row) => `${row.name} 连续失败 ${row.consecutiveFailures} 次`).join('、')}，还没到失效`
          : `${enabled.length} 个在采信源都正常`,
    action: broken.length > 0 ? 'agent 每小时自动修，修不好的在信源页处理' : '看信源和抓取记录',
  });

  const waiting = backlog.extract + backlog.enrich + backlog.embed;
  const oldestMinutes = backlog.oldestAt ? minutesSince(backlog.oldestAt, now) : null;
  const backlogTone: Tone =
    oldestMinutes !== null && oldestMinutes > 180
      ? 'bad'
      : (oldestMinutes !== null && oldestMinutes > 60) || waiting > 500
        ? 'warn'
        : 'ok';
  checks.push({
    key: 'backlog',
    label: '处理积压',
    href: '/pipeline',
    tone: backlogTone,
    text:
      waiting === 0
        ? '没有排队的条目'
        : `${waiting} 条排队，最早的进来 ${oldestMinutes} 分钟${backlogTone === 'ok' ? '' : '，处理跟不上'}`,
    action: '看处理流程和 LLM 网关',
  });
  checks.push({
    key: 'failed',
    label: '处理失败',
    href: '/pipeline#failed',
    tone: backlog.failedLastDay > 0 ? 'bad' : backlog.failedTotal > 0 ? 'warn' : 'ok',
    text:
      backlog.failedLastDay > 0
        ? `近 24 小时 ${backlog.failedLastDay} 个条目标为失败`
        : backlog.failedTotal > 0
          ? `近 24 小时没有新的失败，之前累计 ${backlog.failedTotal} 个`
          : '没有标为失败的条目',
    action: '看失败原因；网关故障造成的用 items requeue-failed 放回',
  });

  const gatewayTone: Tone =
    gateway.callsLastHour === 0
      ? 'unknown'
      : gateway.gatewayFailuresLastHour >= gateway.callsLastHour
        ? 'bad'
        : gateway.gatewayFailuresLastHour > 0
          ? 'warn'
          : 'ok';
  checks.push({
    key: 'gateway',
    label: 'LLM 网关',
    href: '/pipeline#llm',
    tone: gatewayTone,
    text:
      gateway.callsLastHour === 0
        ? `一小时内没有调用${gateway.lastSucceededAt ? `，上次成功在 ${clock(gateway.lastSucceededAt)}` : ''}`
        : gateway.gatewayFailuresLastHour > 0
          ? `一小时内 ${gateway.callsLastHour} 次调用里 ${gateway.gatewayFailuresLastHour} 次网关故障`
          : `一小时内 ${gateway.callsLastHour} 次调用都通${
              gateway.gatewayFailuresLastDay > 0 && gateway.lastGatewayFailureAt
                ? `；24 小时内有 ${gateway.gatewayFailuresLastDay} 次故障，最近一次在 ${clock(gateway.lastGatewayFailureAt)}`
                : ''
            }`,
    action: '看 worker 日志和密钥文件',
  });

  const failedAgents = agentLatest.filter((row) => row.status === 'failed');
  checks.push({
    key: 'agent',
    label: 'Agent 任务',
    href: failedAgents.length === 1 ? `/agent?run=${failedAgents[0]!.id}` : '/agent',
    tone: failedAgents.length > 0 ? 'bad' : 'ok',
    text:
      failedAgents.length > 0
        ? failedAgents
            .map(
              (row) =>
                `${AGENT_TASK_LABELS[row.kind]} ${dayOf(row.startedAt) === today ? '今天 ' : ''}${stamp(row.startedAt, today)} 失败：${row.error ?? '原因未知'}`,
            )
            .join('；')
        : '每种任务最近一次都成功了',
    action: '看 Agent 记录里的日志',
  });

  const badColumns = columns.filter((column) => column.tone === 'bad');
  const warnColumns = columns.filter((column) => column.tone === 'warn');
  checks.push({
    key: 'columns',
    label: '专栏定时任务',
    href: '/columns',
    tone: badColumns.length > 0 ? 'bad' : warnColumns.length > 0 ? 'warn' : 'ok',
    text:
      badColumns.length + warnColumns.length > 0
        ? [...badColumns, ...warnColumns]
            .map((column) => `${column.label}，${column.note}`)
            .join('；')
        : `${columns.length} 个专栏的定时任务都正常`,
    action: '看专栏状态和 worker 日志',
  });

  checks.push({
    key: 'demo',
    label: '演示库同步',
    tone: !demo
      ? 'unknown'
      : demo.state === 'failed'
        ? 'bad'
        : demo.state === 'stale'
          ? 'warn'
          : 'ok',
    text: !demo
      ? 'worker 没开同步'
      : demo.state === 'failed'
        ? `${clock(demo.failedAt)} 同步出错：${demo.message || '原因未知'}`
        : demo.state === 'stale'
          ? `超过 ${DEMO_SYNC_STALE_HOURS} 小时没有成功同步${demo.lastSucceededAt ? `，上次在 ${clock(demo.lastSucceededAt)}` : ''}`
          : demo.state === 'idle'
            ? '还没同步过'
            : '每小时 35 分同步，最近一次成功',
    action: '看 worker 日志，处理后执行 bin/sheepfold demo sync',
  });

  for (const login of logins.statuses) {
    checks.push({
      key: login.key,
      label: login.label,
      href: `/login#${login.key}`,
      tone: login.tone,
      text: login.text,
      action:
        login.key === 'wechat' || login.key === 'x'
          ? '去登录页看怎么处理'
          : '在采价用的 Chrome 里登录或看一眼，再点恢复采集',
    });
  }

  const bad = (key: string) => checks.find((check) => check.key === key)?.tone === 'bad';
  const badges: Badges = {};
  if (broken.length > 0) badges.sources = `${broken.length} 个失效信源`;
  if (bad('backlog') || bad('failed') || bad('gateway')) badges.pipeline = '处理流程有问题';
  if (failedAgents.length > 0) badges.agent = `${failedAgents.length} 种任务最近一次失败`;
  if (badColumns.length > 0) badges.columns = `${badColumns.length} 个专栏的任务在失败`;
  const badLogins = logins.statuses.filter((login) => login.tone === 'bad');
  if (badLogins.length > 0)
    badges.login = badLogins.map((login) => `${login.label}${login.word}`).join('、');

  return { clock: time, checks, badges, columns, logins, backlog };
}

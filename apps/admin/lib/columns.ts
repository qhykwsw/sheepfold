import {
  getColumnFreshness,
  listQueueJobs,
  listQueueSchedules,
  type Database,
} from '@sheepfold/db';
import { dayRange, shiftDay } from '@sheepfold/domain';
import { cadenceOf, SCHEDULES, scheduleTask, type Schedule } from '@sheepfold/queue';
import { ago, dayOf } from './format';
import { worst, type CellState, type Tone } from './tone';

interface JobSpec {
  schedule: Schedule;
  label: string;
}

const job = (schedule: Schedule, label: string): JobSpec => ({ schedule, label });

const COLUMN_JOBS: { key: string; label: string; jobs: JobSpec[] }[] = [
  { key: 'rankings', label: '模型排行', jobs: [job(SCHEDULES.rankings, '榜单和评测')] },
  { key: 'competitions', label: 'AI 比赛', jobs: [job(SCHEDULES.competitions, '平台列表')] },
  { key: 'oss', label: '开源项目', jobs: [job(SCHEDULES.oss, '搜索和星数')] },
  { key: 'earnings', label: '财报', jobs: [job(SCHEDULES.earnings, '披露')] },
  { key: 'pc_parts', label: '配件行情', jobs: [job(SCHEDULES.pcPartBrowse, '采价场次')] },
  { key: 'giveaways', label: '喜加一', jobs: [job(SCHEDULES.giveaways, '列表')] },
  { key: 'licenses', label: '版号', jobs: [job(SCHEDULES.licenses, '批次')] },
  {
    key: 'indie',
    label: '独立游戏、大厂游戏',
    jobs: [
      job(SCHEDULES.gamesRefresh, '榜单'),
      job(SCHEDULES.gamesPlayers, '同时在线'),
      job(SCHEDULES.gamesFollowers, '关注数'),
      job(SCHEDULES.gamesBilibili, 'B 站播放'),
    ],
  },
  {
    key: 'mini_games',
    label: '小游戏',
    jobs: [job(SCHEDULES.miniTaptap, 'TapTap'), job(SCHEDULES.miniGravity, '微信、抖音')],
  },
  {
    key: 'mobile_revenue',
    label: '手游收入榜',
    jobs: [job(SCHEDULES.mobileRevenue, '畅销榜')],
  },
  { key: 'steam', label: 'Steam 游戏库', jobs: [job(SCHEDULES.steamCatalog, '全量')] },
];

const matches = (spec: JobSpec, row: { name: string; task: string }) =>
  row.name === spec.schedule.queue && row.task === scheduleTask(spec.schedule);

const QUEUES = [
  ...new Set(COLUMN_JOBS.flatMap((column) => column.jobs.map((j) => j.schedule.queue))),
];

// pg-boss 在 worker 重启时把还在跑的任务记成失败，原因就是这一句
const INTERRUPTED = 'pg-boss shut down while active';

export interface ColumnJob {
  label: string;
  cadence: string;
  lastOk: Date | null;
  failMessage: string | null;
  ok7: number;
  failed7: number;
  running: boolean;
  tone: Tone;
  note: string;
  strip: CellState[];
}

export interface ColumnStatus {
  key: string;
  label: string;
  tone: Tone;
  lastOk: Date | null;
  note: string;
  dataAt: Date | null;
  jobs: ColumnJob[];
  strip: CellState[];
}

export const COLUMN_TONE_WORD: Record<Tone, string> = {
  ok: '正常',
  warn: '留意',
  bad: '失败',
  unknown: '没数据',
};

function shortMessage(message: string | null): string | null {
  if (!message) return null;
  const text = message.trim();
  if (text === INTERRUPTED) return text;
  if (text.startsWith('[')) {
    try {
      const [issue] = JSON.parse(text) as { path?: unknown[]; code?: string; message?: string }[];
      if (issue) {
        const field = issue.path?.join('.') || '参数';
        return issue.code === 'invalid_value'
          ? `任务参数 ${field} 不在可选值里`
          : `任务参数 ${field} 不对：${(issue.message ?? '').slice(0, 60)}`;
      }
    } catch {
      // 不是 JSON 就照原样截断
    }
  }
  const line = text.split('\n')[0]!;
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

type JobRow = Awaited<ReturnType<typeof listQueueJobs>>[number];

function stripOf(rows: JobRow[], week: string[]): CellState[] {
  return week.map((day): CellState => {
    const finished = rows.filter((row) => row.day === day && row.state !== 'active');
    if (finished.length === 0) return rows.some((row) => row.day === day) ? 'running' : null;
    const failed = finished.filter(
      (row) => row.state === 'failed' && row.message !== INTERRUPTED,
    ).length;
    if (failed === 0) return 'ok';
    return failed === finished.length ? 'failed' : 'mixed';
  });
}

function jobStatus(
  spec: JobSpec,
  rows: JobRow[],
  cron: string | undefined,
  week: string[],
  now: Date,
): ColumnJob {
  const finished = rows
    .filter((row) => row.state !== 'active' && row.at)
    .sort((a, b) => b.at!.getTime() - a.at!.getTime());
  const lastOk = finished.find((row) => row.state === 'completed')?.at ?? null;
  const lastFail = finished.find((row) => row.state === 'failed');
  const latest = finished[0];
  let tone: Tone = 'ok';
  let note = lastOk ? `${ago(lastOk, now)}更新` : '7 天内没有成功过';
  if (!lastOk) {
    tone = finished.length > 0 ? 'bad' : 'unknown';
    if (lastFail) note = `7 天里 ${finished.length} 次全部失败：${lastFail.message ?? '原因未知'}`;
    else note = '7 天内没有运行记录';
  } else if (latest?.state === 'failed') {
    const interrupted = latest.message === INTERRUPTED;
    tone = interrupted ? 'warn' : 'bad';
    note = interrupted ? '上一次被 worker 重启打断' : `上一次失败：${latest.message ?? '原因未知'}`;
  } else if (now.getTime() - lastOk.getTime() > (spec.schedule.staleHours ?? 24) * 2 * 3_600_000) {
    tone = 'warn';
    note = `${ago(lastOk, now)}更新，超过两个周期`;
  }
  return {
    label: spec.label,
    cadence: cadenceOf(cron),
    lastOk,
    failMessage: lastFail?.message === INTERRUPTED ? null : (lastFail?.message ?? null),
    ok7: finished.filter((row) => row.state === 'completed').length,
    failed7: finished.filter((row) => row.state === 'failed' && row.message !== INTERRUPTED).length,
    running: rows.some((row) => row.state === 'active'),
    tone,
    note,
    strip: stripOf(rows, week),
  };
}

export async function loadColumnStatuses(db: Database, now: Date): Promise<ColumnStatus[]> {
  const today = dayOf(now);
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6));
  const [schedules, raw, freshness] = await Promise.all([
    listQueueSchedules(db),
    listQueueJobs(db, QUEUES, dayRange(week[0]!).from),
    getColumnFreshness(db),
  ]);
  const rows = raw.map((row) => ({ ...row, message: shortMessage(row.message) }));
  const dataAt: Partial<Record<string, Date | null>> = {
    rankings: [freshness.rankings, freshness.benchmarks]
      .filter((value): value is Date => value !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0],
    competitions: freshness.competitions,
    giveaways: freshness.giveaways,
    licenses: freshness.licenses,
    earnings: freshness.earnings,
  };

  return COLUMN_JOBS.map((column) => {
    const jobs = column.jobs.map((spec) =>
      jobStatus(
        spec,
        rows.filter((row) => matches(spec, row)),
        schedules.find((s) => s.name === spec.schedule.queue && s.key === spec.schedule.key)?.cron,
        week,
        now,
      ),
    );
    const tone = worst(jobs.map((job) => job.tone));
    const lastOk =
      jobs
        .map((job) => job.lastOk)
        .filter((value): value is Date => value !== null)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const flagged = jobs.find((job) => job.tone === tone && tone !== 'ok');
    const mine = rows.filter((row) => column.jobs.some((spec) => matches(spec, row)));
    return {
      key: column.key,
      label: column.label,
      tone,
      lastOk,
      note: flagged
        ? `${jobs.length > 1 ? `${flagged.label}：` : ''}${flagged.note}`
        : (jobs[0]?.note ?? ''),
      dataAt: dataAt[column.key] ?? null,
      jobs,
      strip: stripOf(mine, week),
    };
  });
}

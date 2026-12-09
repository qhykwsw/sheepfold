import {
  findCompetitionClues,
  findSimilarCompetitions,
  getCompetition,
  listAgentActions,
  listCompetitionsToVerify,
  listOpenCompetitions,
  rekeyCompetition,
  saveCompetitions,
  setCompetitionHidden,
  type CompetitionCard,
} from '@sheepfold/db';
import {
  canonicalCompetitionUrl,
  COMPETITION_AGENT_SOURCE,
  COMPETITION_KIND_LABELS,
  COMPETITION_VERIFY_DAYS,
  competitionClosesAt,
  CompetitionInput,
} from '@sheepfold/domain';
import { CommandError, record } from './commands';
import type { WebCommandDeps } from './web';
import { USER_AGENT } from '@sheepfold/sources';

const MAX_DAYS_AHEAD = 730;
const DUE_LIMIT = 30;
const CLUE_LIMIT = 60;

export interface CompetitionDeps extends WebCommandDeps {
  reach?: (url: string) => Promise<string | null>;
}

const time = (date: Date | null | undefined) =>
  date
    ? date.toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

function line(row: CompetitionCard): string {
  const deadline = row.registrationDeadline
    ? `报名截止 ${time(row.registrationDeadline)}${row.submissionDeadline ? `，提交截止 ${time(row.submissionDeadline)}` : ''}`
    : `提交截止 ${time(row.submissionDeadline)}`;
  return [
    `#${row.id} [${COMPETITION_KIND_LABELS[row.kind]}] ${row.name}`,
    `   ${[row.organizer, row.platform].filter(Boolean).join(' / ') || '主办方不详'} · ${deadline} · 奖金 ${row.prize ?? '—'} · 来源 ${row.source}`,
    `   ${row.url}`,
    ...(row.restrictions ? [`   参赛限制：${row.restrictions}`] : []),
    ...(row.needsReview ? [`   待复核：${row.needsReview}`] : []),
    ...(row.hidden ? ['   （已隐藏）'] : []),
  ].join('\n');
}

export async function competitionsList(deps: CompetitionDeps, all: boolean): Promise<string> {
  const rows = await listOpenCompetitions(deps.db, deps.now(), all);
  if (rows.length === 0) return '库里没有在办的比赛';
  return `在办的比赛 ${rows.length} 个，按截止时间从近到远（北京时间）：\n${rows.map(line).join('\n')}`;
}

export async function competitionsCheck(
  deps: CompetitionDeps,
  url: string,
  name: string,
): Promise<string> {
  if (!url && !name) throw new CommandError('需要 --url 或 --name');
  const similar = await findSimilarCompetitions(deps.db, url, name);
  if (similar.length === 0) return '库里没有这个比赛';
  return `库里可能是同一个比赛的记录：\n${similar
    .map(
      (row) =>
        `#${row.id} ${row.name} · 来源 ${row.source}${row.hidden ? ' · 已隐藏' : ''} · 截止 ${time(row.closesAt)}\n   ${row.url}`,
    )
    .join('\n')}`;
}

async function reachDirectly(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    });
    await response.body?.cancel();
    return response.status < 400 ? null : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof Error && error.name === 'TimeoutError' ? '超时' : '连接失败';
  }
}

export async function competitionsSave(
  deps: CompetitionDeps,
  json: string,
  note: string,
  replaceId: number | null,
): Promise<string> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new CommandError(`不是合法的 JSON：${error instanceof Error ? error.message : error}`);
  }
  const parsed = CompetitionInput.safeParse(value);
  if (!parsed.success) {
    throw new CommandError(
      `比赛的字段不对：\n${parsed.error.issues
        .map((issue) => `- ${issue.path.join('.') || '（整体）'}：${issue.message}`)
        .join('\n')}`,
    );
  }
  const input = parsed.data;
  const now = deps.now();
  const closesAt = competitionClosesAt(input)!;
  if (closesAt <= now) throw new CommandError(`${time(closesAt)} 已经截止，不收录`);
  if (closesAt.getTime() - now.getTime() > MAX_DAYS_AHEAD * 86_400_000) {
    throw new CommandError(`截止时间 ${time(closesAt)} 离现在超过两年，核对一下年份`);
  }

  const externalId = canonicalCompetitionUrl(input.url);
  const similar = await findSimilarCompetitions(deps.db, input.url, input.name);
  const describe = (row: (typeof similar)[number]) => `#${row.id} ${row.name}（${row.url}）`;
  const hidden = similar.find((row) => row.hidden);
  if (hidden) throw new CommandError(`这个比赛已经被隐藏，不再收录：${describe(hidden)}`);
  const polled = similar.find((row) => row.source !== COMPETITION_AGENT_SOURCE);
  if (polled) {
    throw new CommandError(`库里已经有了，是程序从平台抓的，不用你收：${describe(polled)}`);
  }
  if (replaceId !== null) {
    const target = await getCompetition(deps.db, replaceId);
    if (!target || target.source !== COMPETITION_AGENT_SOURCE) {
      throw new CommandError(`--replace 指的 #${replaceId} 不是 agent 收录的比赛`);
    }
    await rekeyCompetition(deps.db, replaceId, externalId);
  } else {
    const sameName = similar.find((row) => canonicalCompetitionUrl(row.url) !== externalId);
    if (sameName) {
      throw new CommandError(
        `库里有同名的比赛，链接不一样：${describe(sameName)}\n是同一个比赛、想换成这个链接，就加 --replace ${sameName.id}；不是同一个，就把 name 写得更具体`,
      );
    }
  }

  // 有的站拦直连、不拦读网页接口：这次运行里 web fetch 读到过的就不再直连
  const fetched =
    deps.runId !== null &&
    (await listAgentActions(deps.db, deps.runId)).some(
      (row) => row.action === 'web.fetch' && canonicalCompetitionUrl(row.subject) === externalId,
    );
  const unreachable = fetched ? null : await (deps.reach ?? reachDirectly)(input.url);
  if (unreachable && !input.needsReview) {
    throw new CommandError(
      `原页面打不开（${unreachable}）：${input.url}\n先确认链接没写错；用 web fetch 读得到就先读一遍再保存，读不到但页面确实存在的，在 needsReview 里写明再保存`,
    );
  }

  const { added } = await saveCompetitions(
    deps.db,
    [{ source: COMPETITION_AGENT_SOURCE, externalId, ...input }],
    now,
    true,
  );
  await record(
    deps,
    'competitions.save',
    input.name,
    {
      url: input.url,
      kind: input.kind,
      closesAt: closesAt.toISOString(),
      needsReview: input.needsReview,
    },
    note,
  );
  return `${added > 0 ? '已收录' : '已更新'}：${input.name}（${time(closesAt)} 截止${input.needsReview ? '，待复核' : ''}）`;
}

export async function competitionsDue(deps: CompetitionDeps): Promise<string> {
  const rows = await listCompetitionsToVerify(
    deps.db,
    deps.now(),
    COMPETITION_VERIFY_DAYS,
    DUE_LIMIT,
  );
  if (rows.length === 0) return `没有该核对的比赛（${COMPETITION_VERIFY_DAYS} 天内都核对过）`;
  return `该重新核对的比赛 ${rows.length} 个：\n${rows
    .map((row) => `${line(row)}\n   上次核对：${time(row.verifiedAt)}`)
    .join('\n')}`;
}

export async function competitionsHide(
  deps: CompetitionDeps,
  id: number,
  note: string,
): Promise<string> {
  const target = await getCompetition(deps.db, id);
  if (!target) throw new CommandError(`没有 #${id} 这个比赛`);
  await setCompetitionHidden(deps.db, id, true);
  await record(deps, 'competitions.hide', target.name, { id, url: target.url }, note);
  return `已隐藏 #${id} ${target.name}`;
}

export async function competitionsClues(deps: CompetitionDeps, days: number): Promise<string> {
  const since = new Date(deps.now().getTime() - days * 86_400_000);
  const rows = await findCompetitionClues(deps.db, since, CLUE_LIMIT);
  if (rows.length === 0) return `近 ${days} 天收进来的条目里没有提到比赛的`;
  return `近 ${days} 天提到比赛的条目 ${rows.length} 个（只是线索，要去原页面核对）：\n${rows
    .map(
      (row) =>
        `- ${row.title}（${row.sourceName} · ${time(row.at)}）\n   ${row.url}${row.summary ? `\n   ${row.summary.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`,
    )
    .join('\n')}`;
}

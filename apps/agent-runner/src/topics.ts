import {
  archiveTopic,
  assignEventTopics,
  createTopic,
  getTopic,
  getTopicSeries,
  listActiveTopics,
  listTopicEvents,
  listUnassignedEvents,
  mergeTopics,
  saveTrendAnalysis,
  unassignEventTopic,
  listDomains,
  updateTopic,
  type Database,
  type TopicDay,
} from '@sheepfold/db';
import { type DomainSlug, shanghaiDay, shiftDay } from '@sheepfold/domain';
import { CommandError, record, time, type CommandDeps } from './commands';

const day = (date: Date) => shanghaiDay(date);

async function requireTopic(db: Database, topicId: number) {
  const topic = await getTopic(db, topicId);
  if (!topic || topic.id !== topicId || topic.status !== 'active') {
    throw new CommandError(`话题 #${topicId} 不存在或已停用`);
  }
  return topic;
}

export async function topicsList(deps: CommandDeps): Promise<string> {
  const now = deps.now();
  const list = await listActiveTopics(deps.db);
  const series = await getTopicSeries(
    deps.db,
    list.map((t) => t.id),
    shanghaiDay(new Date(now.getTime() - 13 * 86_400_000)),
    shanghaiDay(now),
  );
  if (list.length === 0) return '还没有话题。';
  return [
    `在用话题 ${list.length} 个（讨论度：近 7 天 / 前 7 天）：`,
    ...list.map((topic) => {
      const days = series.get(topic.id) ?? [];
      const sum = (slice: TopicDay[]) => Math.round(slice.reduce((s, d) => s + d.buzz, 0));
      return `#${topic.id} ${topic.name}［${topic.domains.join('/')}］事件 ${topic.eventCount} 个，讨论度 ${sum(days.slice(7))} / ${sum(days.slice(0, 7))}，最近事件 ${time(topic.lastEventAt)}\n  ${topic.description}`;
    }),
  ].join('\n');
}

const TOPIC_EVENT_LIMIT = 60;
const WEEK_EVENT_LIMIT = 60;
const EARLIER_EVENT_LIMIT = 40;

type TopicEvent = Awaited<ReturnType<typeof listTopicEvents>>[number];
const eventLine = (e: TopicEvent) =>
  `  #${e.id} ${day(e.firstReportedAt)} ${e.titleZh}（${e.sourceCount} 个信源，重要度 ${e.importance}）`;

export async function topicsShow(
  deps: CommandDeps,
  topicId: number,
  days: number,
  until?: string,
): Promise<string> {
  const topic = await requireTopic(deps.db, topicId);
  if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    throw new CommandError('--until 格式是 YYYY-MM-DD');
  }
  const end = until ? new Date(`${shiftDay(until, 1)}T00:00:00+08:00`) : deps.now();
  const lastDay = until ?? shanghaiDay(end);
  const from = new Date(end.getTime() - days * 86_400_000);
  const weekStart = new Date(end.getTime() - 7 * 86_400_000);
  const [series, events, before] = await Promise.all([
    getTopicSeries(deps.db, [topic.id], shiftDay(lastDay, -(days - 1)), lastDay),
    until
      ? listTopicEvents(deps.db, topic.id, weekStart, WEEK_EVENT_LIMIT, end, 'important')
      : listTopicEvents(deps.db, topic.id, from, TOPIC_EVENT_LIMIT),
    until
      ? listTopicEvents(deps.db, topic.id, from, EARLIER_EVENT_LIMIT, weekStart, 'important')
      : [],
  ]);
  const earlier = before.filter((e) => !events.some((shown) => shown.id === e.id));
  const span = until ? `到 ${until} 为止的 ${days} 天` : `近 ${days} 天`;
  const daily = series.get(topic.id) ?? [];
  const weeks: string[] = [];
  for (let end = daily.length; end > 0; end -= 7) {
    const week = daily.slice(Math.max(0, end - 7), end);
    const buzz = Math.round(week.reduce((s, d) => s + d.buzz, 0));
    const count = week.reduce((s, d) => s + d.events, 0);
    weeks.unshift(`  ${week[0]!.day} ~ ${week.at(-1)!.day}：讨论度 ${buzz}，事件 ${count} 个次`);
  }
  return [
    `#${topic.id} ${topic.name}［${topic.domains.join('/')}］`,
    `范围：${topic.description}`,
    '',
    `${span}每周讨论度：`,
    ...weeks,
    '',
    ...(until
      ? [
          `${shiftDay(until, -6)} 到 ${until} 这一周的事件（列 ${events.length} 个，重要度高的在前）：`,
          ...events.map(eventLine),
          '',
          `这一周之前的事件（列 ${earlier.length} 个，重要度高的在前）：`,
          ...earlier.map(eventLine),
        ]
      : [`${span}的事件（${events.length} 个，最近的在前）：`, ...events.map(eventLine)]),
  ].join('\n');
}

export async function topicsUnassigned(deps: CommandDeps, days: number): Promise<string> {
  const since = new Date(deps.now().getTime() - days * 86_400_000);
  const events = await listUnassignedEvents(deps.db, since, 50, 120);
  return [
    `近 ${days} 天没有归入任何话题、重要度 ≥ 50 的事件（${events.length} 个）：`,
    ...events.map(
      (e) =>
        `  #${e.id} ${day(e.firstReportedAt)}［${e.domains.join('/')}］${e.titleZh}（重要度 ${e.importance}，${e.sourceCount} 个信源）`,
    ),
  ].join('\n');
}

async function parseDomains(db: Database, value: string | undefined): Promise<DomainSlug[]> {
  const known = (await listDomains(db)).map((d) => d.slug);
  const domains = (value ?? '')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
  if (domains.length === 0 || domains.some((d) => !known.includes(d))) {
    throw new CommandError(`--domains 取这些领域里的一个或多个，逗号分隔：${known.join('、')}`);
  }
  return domains;
}

function checkTopicText(name: string, description: string) {
  if (name.length < 2 || name.length > 20) throw new CommandError('话题名称 2 到 20 个字');
  if (description.length < 10)
    throw new CommandError('范围界定至少 10 个字，写清包含什么、不包含什么');
}

export async function topicsCreate(
  deps: CommandDeps,
  input: { name: string; description: string; domains: string | undefined },
  note: string,
): Promise<string> {
  const name = input.name.trim();
  const description = input.description.trim();
  checkTopicText(name, description);
  const domains = await parseDomains(deps.db, input.domains);
  const existing = (await listActiveTopics(deps.db)).find((t) => t.name === name);
  if (existing) throw new CommandError(`已有同名话题 #${existing.id}`);
  const id = await createTopic(deps.db, { name, description, domains });
  await record(deps, 'topics.create', `#${id}`, { id, name, description, domains }, note);
  return `已新建话题 #${id} ${name}；处理流程会在几分钟内回溯归类近 30 天的事件`;
}

export async function topicsUpdate(
  deps: CommandDeps,
  topicId: number,
  input: {
    name?: string | undefined;
    description?: string | undefined;
    domains?: string | undefined;
  },
  note: string,
): Promise<string> {
  const topic = await requireTopic(deps.db, topicId);
  const name = input.name?.trim() || topic.name;
  const description = input.description?.trim() || topic.description;
  checkTopicText(name, description);
  const domains = input.domains ? await parseDomains(deps.db, input.domains) : topic.domains;
  await updateTopic(deps.db, topicId, { name, description, domains });
  await record(
    deps,
    'topics.update',
    `#${topicId}`,
    { before: topic, after: { name, description, domains } },
    note,
  );
  return `已更新话题 #${topicId}；处理流程会按新范围重新回溯归类`;
}

export async function topicsMerge(
  deps: CommandDeps,
  keepId: number,
  otherId: number,
  note: string,
) {
  try {
    await mergeTopics(deps.db, keepId, otherId);
  } catch (error) {
    throw new CommandError((error as Error).message);
  }
  await record(deps, 'topics.merge', `#${keepId}`, { keepId, otherId }, note);
  return `已把话题 #${otherId} 并入 #${keepId}，旧链接会跳转到 #${keepId}`;
}

export async function topicsArchive(deps: CommandDeps, topicId: number, note: string) {
  if (!(await archiveTopic(deps.db, topicId)))
    throw new CommandError(`话题 #${topicId} 不存在或已停用`);
  await record(deps, 'topics.archive', `#${topicId}`, { topicId }, note);
  return `已归档话题 #${topicId}`;
}

export async function topicsAssign(
  deps: CommandDeps,
  topicId: number,
  eventIds: number[],
  note: string,
) {
  await requireTopic(deps.db, topicId);
  await assignEventTopics(
    deps.db,
    eventIds.map((eventId) => ({ eventId, topicId })),
    'agent',
  );
  await record(deps, 'topics.assign', `#${topicId}`, { topicId, eventIds }, note);
  return `已把 ${eventIds.map((id) => `#${id}`).join('、')} 归入话题 #${topicId}`;
}

export async function topicsUnassign(
  deps: CommandDeps,
  topicId: number,
  eventId: number,
  note: string,
) {
  if (!(await unassignEventTopic(deps.db, topicId, eventId))) {
    throw new CommandError(`事件 #${eventId} 不在话题 #${topicId} 里`);
  }
  await record(deps, 'topics.unassign', `#${topicId}`, { topicId, eventId }, note);
  return `已把事件 #${eventId} 移出话题 #${topicId}`;
}

export async function trendsSave(
  deps: CommandDeps,
  input: { topicId: number; weekStart: string; title: string; content: string },
  note: string,
): Promise<string> {
  await requireTopic(deps.db, input.topicId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart))
    throw new CommandError('--week 格式是 YYYY-MM-DD');
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title) throw new CommandError('需要 --title');
  if (content.length < 300) throw new CommandError(`正文只有 ${content.length} 字，至少 300 字`);
  const id = await saveTrendAnalysis(deps.db, {
    topicId: input.topicId,
    weekStart: input.weekStart,
    title,
    content,
    agentRunId: deps.runId,
  });
  await record(
    deps,
    'trends.save',
    `#${input.topicId}`,
    { id, weekStart: input.weekStart, title, length: content.length },
    note,
  );
  return `已保存话题 #${input.topicId} ${input.weekStart} 这一周的趋势解读`;
}

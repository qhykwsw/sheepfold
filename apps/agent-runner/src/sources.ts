import {
  findSourceBySlug,
  getSourceWithConfig,
  listFetchRuns,
  listRecentItems,
  listSourceConfigs,
  recordAgentAction,
  switchSourceConfig,
  type Database,
} from '@sheepfold/db';
import { type FetchedItem, SourceConfig } from '@sheepfold/domain';
import { CommandError, time, type CommandDeps } from './commands';

async function requireSource(db: Database, slug: string) {
  const source = await findSourceBySlug(db, slug);
  if (!source) throw new CommandError(`没有 slug 为 ${slug} 的信源`);
  return source;
}

export function parseConfig(json: string): SourceConfig {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new CommandError(`配置不是合法的 JSON：${(error as Error).message}`);
  }
  const parsed = SourceConfig.safeParse(value);
  if (!parsed.success) throw new CommandError(`配置不符合 SourceConfig：${parsed.error.message}`);
  return parsed.data;
}

export async function sourceShow(deps: CommandDeps, slug: string): Promise<string> {
  const source = await requireSource(deps.db, slug);
  const [current, configs, runs, items] = await Promise.all([
    getSourceWithConfig(deps.db, source.id),
    listSourceConfigs(deps.db, source.id),
    listFetchRuns(deps.db, { sourceId: source.id, limit: 8, offset: 0 }),
    listRecentItems(deps.db, source.id, 8),
  ]);
  return [
    `${source.name}（${source.slug}）类型 ${source.type}，级别 ${source.tier}，抓取间隔 ${source.intervalMinutes} 分钟`,
    `状态 ${source.health}，连续失败 ${source.consecutiveFailures} 次，最近成功 ${time(source.lastSucceededAt)}，${source.enabled ? '已启用' : '已停用'}`,
    source.notes ? `备注：${source.notes}` : '',
    '',
    `当前配置（v${current?.config?.version ?? '?'}）：`,
    JSON.stringify(current?.config?.spec ?? null, null, 2),
    '',
    '配置历史：',
    ...configs.map((c) => `  v${c.version} ${c.author} ${time(c.createdAt)} ${c.note ?? ''}`),
    '',
    '最近的抓取：',
    ...runs.rows.map(
      (r) =>
        `  ${time(r.startedAt)} ${r.status} 抓到 ${r.itemsFetched ?? 0} 条` +
        (r.errorKind ? ` [${r.errorKind}] ${r.errorMessage ?? ''}` : ''),
    ),
    '',
    '最近的条目：',
    ...items.map((i) => `  ${time(i.publishedAt ?? i.discoveredAt)} ${i.title}\n    ${i.url}`),
  ]
    .filter((line, index, lines) => line !== '' || lines[index - 1] !== '')
    .join('\n');
}

export interface TryResult {
  ok: boolean;
  report: string;
}

export async function sourceTry(
  deps: CommandDeps,
  slug: string,
  spec?: SourceConfig,
): Promise<TryResult> {
  const source = await requireSource(deps.db, slug);
  const config = spec ?? (await getSourceWithConfig(deps.db, source.id))?.config?.spec;
  if (!config) throw new CommandError(`${slug} 没有当前配置`);
  let fetched: FetchedItem[];
  try {
    fetched = await deps.fetcher(config);
  } catch (error) {
    const kind = (error as { kind?: string }).kind;
    return {
      ok: false,
      report: `试抓失败${kind ? ` [${kind}]` : ''}：${(error as Error).message}`,
    };
  }
  if (fetched.length === 0 && !config.allowEmpty) {
    return { ok: false, report: '试抓失败：没有抓到条目' };
  }
  const dated = fetched.filter((item) => item.publishedAt).length;
  const lines = [
    `试抓成功：${fetched.length} 个条目，其中 ${dated} 个有发布时间`,
    ...fetched
      .slice(0, 5)
      .map((item) => `  ${time(item.publishedAt)} ${item.title}\n    ${item.url}`),
  ];
  if (fetched.length > 0 && dated === 0)
    lines.push('注意：所有条目都没有发布时间，首报会改用发现时间');
  return { ok: true, report: lines.join('\n') };
}

export async function sourceApply(
  deps: CommandDeps,
  slug: string,
  spec: SourceConfig,
  note: string,
): Promise<string> {
  const source = await requireSource(deps.db, slug);
  const tried = await sourceTry(deps, slug, spec);
  if (!tried.ok) throw new CommandError(`${tried.report}\n未生效。`);
  const configId = await switchSourceConfig(deps.db, source.id, spec, 'agent', note);
  await recordAgentAction(deps.db, {
    runId: deps.runId,
    action: 'source.apply',
    subject: slug,
    detail: { configId, spec },
    note,
  });
  return `${tried.report}\n已生效，下一分钟内按新配置重抓。`;
}

import { findSourceBySlug, listFetchRuns, listRecentItems, listSourceConfigs } from '@sheepfold/db';
import { cn } from '@sheepfold/ui/lib/utils';
import { RUN_TRIGGER_LABELS } from '@sheepfold/domain';
import { getDb } from '@/lib/server';
import { duration, stamp } from '@/lib/format';
import { Empty, Fields, PanelLink, SubHead } from './console/panel';
import { Pill } from './console/pill';
import {
  EnabledSwitch,
  RefetchButton,
  RepairButton,
  RollbackButton,
  TierSelect,
} from './source-actions';
import { RelativeTime, RunStatusPill } from './status';

const AUTHOR_LABELS: Record<string, string> = { agent: 'Agent', seed: '信源清单', human: '手动' };

export async function SourceDetail({ slug, today }: { slug: string; today: string }) {
  const db = getDb();
  const source = await findSourceBySlug(db, slug);
  if (!source) return <Empty>没有这个信源：{slug}</Empty>;
  const [configs, runs, items] = await Promise.all([
    listSourceConfigs(db, source.id),
    listFetchRuns(db, { sourceId: source.id, limit: 12, offset: 0 }),
    listRecentItems(db, source.id),
  ]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border-2 border-foreground bg-card px-3.5 py-2.5">
        <label className="flex items-center gap-2 text-[13px]">
          <span className="text-muted-foreground">级别</span>
          <TierSelect sourceId={source.id} tier={source.tier} />
        </label>
        <span className="flex items-center gap-2 text-[13px]">
          <span className="text-muted-foreground">启用</span>
          <EnabledSwitch sourceId={source.id} enabled={source.enabled} />
        </span>
        <span className="ml-auto flex items-center gap-1">
          <RepairButton slug={source.slug} />
          <RefetchButton sourceId={source.id} name={source.name} />
        </span>
      </div>

      <section className="flex flex-col gap-2.5">
        <SubHead>概况</SubHead>
        <Fields
          items={[
            [
              'slug',
              <span key="slug" className="font-mono text-xs">
                {source.slug}
              </span>,
            ],
            ['语言', source.language],
            ['抓取间隔', `${source.intervalMinutes} 分钟`],
            ['最近成功', <RelativeTime key="ok" date={source.lastSucceededAt} />],
            [
              '连续失败',
              <span
                key="failures"
                className={cn(
                  'font-mono tabular-nums',
                  source.consecutiveFailures > 0 && 'text-warn',
                )}
              >
                {source.consecutiveFailures}
              </span>,
            ],
            ['下次抓取', <RelativeTime key="next" date={source.nextFetchAt} />],
            ...(source.notes ? ([['备注', source.notes]] as [string, string][]) : []),
          ]}
        />
      </section>

      <section className="flex flex-col gap-2.5">
        <SubHead right={<PanelLink href={`/runs?source=${source.slug}`}>看全部</PanelLink>}>
          最近抓取
        </SubHead>
        {runs.rows.length === 0 ? (
          <Empty className="py-4">还没有抓取记录</Empty>
        ) : (
          <ul className="[&>li+li]:rule-dots rounded-[12px] border-2 border-foreground bg-card">
            {runs.rows.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]"
              >
                <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                  {stamp(run.startedAt, today)}
                </span>
                <RunStatusPill status={run.status} errorKind={run.errorKind} />
                <span className="text-xs text-subtle-foreground">
                  {RUN_TRIGGER_LABELS[run.trigger]}
                </span>
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  <span className="font-mono">
                    {run.itemsFetched === null ? '—' : `${run.itemsFetched} / ${run.itemsNew}`}
                  </span>
                  <span className="ml-3 inline-block min-w-14 text-right">
                    {duration(run.durationMs)}
                  </span>
                </span>
                {run.errorMessage ? (
                  <p className="w-full text-xs leading-relaxed text-destructive [overflow-wrap:anywhere]">
                    {run.errorMessage}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-subtle-foreground">右边是抓到 / 新增的条目数和耗时</p>
      </section>

      <section className="flex flex-col gap-2.5">
        <SubHead right={`${configs.length} 个版本`}>配置版本</SubHead>
        {configs.map((config) => {
          const current = config.id === source.currentConfigId;
          return (
            <div
              key={config.id}
              className={cn(
                'rounded-[12px] border-2 border-foreground bg-card p-3',
                current && 'bg-wash shadow-hard-sm',
              )}
            >
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                <Pill tone={current ? 'brand' : 'default'} className="font-mono">
                  v{config.version}
                </Pill>
                {current ? <span className="text-xs font-bold">在用</span> : null}
                <span className="text-muted-foreground">
                  {AUTHOR_LABELS[config.author] ?? config.author}
                </span>
                {config.note ? (
                  <span className="min-w-0 text-muted-foreground">{config.note}</span>
                ) : null}
                <span className="ml-auto text-xs text-subtle-foreground">
                  <RelativeTime date={config.createdAt} />
                </span>
                {current ? null : (
                  <RollbackButton
                    sourceId={source.id}
                    configId={config.id}
                    version={config.version}
                  />
                )}
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-muted/70 p-2.5 font-mono text-[11.5px] leading-relaxed">
                {JSON.stringify(config.spec, null, 2)}
              </pre>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-2.5">
        <SubHead>最近条目</SubHead>
        {items.length === 0 ? (
          <Empty className="py-4">还没有条目</Empty>
        ) : (
          <ul className="[&>li+li]:rule-dots rounded-[12px] border-2 border-foreground bg-card">
            {items.map((item) => (
              <li key={item.id} className="flex items-baseline gap-3 px-3 py-2 text-[13px]">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate hover:underline"
                  title={item.title}
                >
                  {item.title}
                </a>
                <span className="shrink-0 font-mono text-xs text-subtle-foreground tabular-nums">
                  {stamp(item.publishedAt ?? item.discoveredAt, today)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

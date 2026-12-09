import type { AgentRunDetail as Detail } from '@sheepfold/db';
import { AGENT_OUTCOME_LABELS } from '@sheepfold/domain';
import type { ReactNode } from 'react';
import { duration, fullTime, int } from '@/lib/format';
import { Empty, Fields, SubHead } from './console/panel';
import { Pill } from './console/pill';
import { RelativeTime } from './status';

const ACTION_LABELS: Record<string, string> = {
  'source.apply': '生效新配置',
  'events.merge': '合并事件',
  'events.split': '拆分事件',
  'events.detach': '移出条目',
  'topics.create': '新建话题',
  'topics.update': '调整话题',
  'topics.merge': '合并话题',
  'topics.archive': '归档话题',
  'topics.assign': '归入话题',
  'topics.unassign': '移出话题',
  'trends.save': '保存趋势解读',
  'items.requeue-failed': '放回失败的条目',
};

export function AgentRunDetail({ detail }: { detail: Detail }) {
  const { run, actions } = detail;

  return (
    <>
      <section className="flex flex-col gap-2.5">
        <SubHead>汇报</SubHead>
        <div className="flex flex-col gap-2 rounded-[12px] border-2 border-foreground bg-card p-3.5">
          {run.outcome ? (
            <Pill tone="outline" className="self-start">
              {AGENT_OUTCOME_LABELS[run.outcome] ?? run.outcome}
            </Pill>
          ) : null}
          {run.summary || !run.error ? (
            <p className="text-[13px] leading-relaxed whitespace-pre-wrap">
              {run.summary || '没有说明'}
            </p>
          ) : null}
          {run.error ? (
            <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-destructive">
              {run.error}
            </p>
          ) : null}
        </div>
        <Fields
          items={[
            [
              '开始',
              <span key="start" title={fullTime(run.startedAt)}>
                <RelativeTime date={run.startedAt} />
              </span>,
            ],
            [
              '耗时',
              run.finishedAt
                ? duration(run.finishedAt.getTime() - run.startedAt.getTime())
                : '还在跑',
            ],
            [
              '执行器',
              <span key="executor" className="font-mono text-xs">
                {run.executor} · {run.model}
              </span>,
            ],
            [
              'token',
              <span key="tokens" className="font-mono tabular-nums">
                {run.tokens === null ? '—' : int(run.tokens)}
              </span>,
            ],
            ...(run.branch
              ? ([
                  [
                    '分支',
                    <span key="branch" className="font-mono text-xs">
                      {run.branch}
                    </span>,
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
      </section>

      <section className="flex flex-col gap-2.5">
        <SubHead right={`${actions.length} 处`}>改动</SubHead>
        {actions.length === 0 ? (
          <Empty className="py-4">这次运行没有改动线上数据</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {actions.map((action) => (
              <li key={action.id} className="rounded-[12px] border-2 border-foreground bg-card p-3">
                <p className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium">
                    {ACTION_LABELS[action.action] ?? action.action}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{action.subject}</span>
                  <span className="ml-auto text-xs text-subtle-foreground">
                    <RelativeTime date={action.createdAt} />
                  </span>
                </p>
                {action.note ? (
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                    {action.note}
                  </p>
                ) : null}
                <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-muted/70 p-2.5 font-mono text-[11.5px] leading-relaxed">
                  {JSON.stringify(action.detail, null, 2)}
                </pre>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <SubHead>执行记录</SubHead>
        <pre className="max-h-[60svh] overflow-auto rounded-xl bg-muted/60 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap border-2 border-foreground [overflow-wrap:anywhere]">
          {run.log || '没有执行记录'}
        </pre>
      </section>
    </>
  );
}

import { cn } from '@sheepfold/ui/lib/utils';
import { ChevronRight, CircleCheck, CircleDashed, CircleX, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Check } from '@/lib/checks';
import type { Tone } from '@/lib/tone';

const ICON = { ok: CircleCheck, warn: TriangleAlert, bad: CircleX, unknown: CircleDashed };
const TEXT: Record<Tone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-destructive',
  unknown: 'text-subtle-foreground',
};

function ProblemRow({ check }: { check: Check }) {
  const Icon = ICON[check.tone];
  const body = (
    <>
      <Icon className={cn('size-3.5 shrink-0 self-center', TEXT[check.tone])} />
      <b className="font-bold text-foreground">{check.label}</b>
      <span className={cn('min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]', TEXT[check.tone])}>
        {check.text}
      </span>
      <span className="ml-auto flex items-center text-xs font-bold text-subtle-foreground group-hover:text-foreground max-md:ml-6">
        {check.action}
        {check.href ? <ChevronRight className="size-3.5" /> : null}
      </span>
    </>
  );
  const row = 'group flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 rounded-[10px] px-2 py-1.5';
  return (
    <li>
      {check.href ? (
        <Link href={check.href} className={cn(row, 'transition-colors hover:bg-wash')}>
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}

export function StatusBand({ checks, meta }: { checks: Check[]; meta?: ReactNode }) {
  const bad = checks.filter((check) => check.tone === 'bad');
  const warn = checks.filter((check) => check.tone === 'warn');
  const ok = checks.filter((check) => check.tone === 'ok');
  const unknown = checks.filter((check) => check.tone === 'unknown');
  const problems = [...bad, ...warn];
  const allOk = problems.length === 0;
  return (
    <section
      aria-label="运行状态"
      className={cn(
        'rounded-[14px] border-2 bg-card px-3.5 text-[12.5px] text-muted-foreground',
        allOk
          ? 'border-foreground shadow-hard-sm'
          : 'border-destructive shadow-[4px_4px_0_var(--destructive)]',
      )}
    >
      <div className="flex min-h-[38px] flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
        <span
          className={cn(
            'flex items-center gap-2 text-[13px]',
            allOk ? 'text-foreground' : 'text-destructive',
          )}
        >
          {allOk ? (
            <span className="size-2.5 animate-blink bg-ok motion-reduce:animate-none" />
          ) : (
            <TriangleAlert className="size-[15px]" />
          )}
          <b className="font-black">
            {allOk
              ? '一切正常'
              : [
                  bad.length > 0 ? `${bad.length} 项要处理` : '',
                  warn.length > 0 ? `${warn.length} 项要留意` : '',
                ]
                  .filter(Boolean)
                  .join('，')}
          </b>
        </span>
        <span className="flex flex-wrap gap-x-4">
          {meta}
          {unknown.length > 0 ? (
            <span title={unknown.map((check) => `${check.label}：${check.text}`).join('\n')}>
              查不到：{unknown.map((check) => check.label).join('、')}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full border-[1.5px] px-2.5 py-px text-xs font-bold tabular-nums max-md:ml-0',
            allOk
              ? 'border-ok bg-ok/10 text-ok'
              : 'border-destructive bg-destructive/10 text-destructive',
          )}
        >
          {allOk ? <CircleCheck className="size-3.5" /> : null}
          {ok.length} / {checks.length - unknown.length} 正常
        </span>
      </div>
      {allOk ? null : (
        <ul className="rule-dots grid gap-0.5 py-2">
          {problems.map((check) => (
            <ProblemRow key={check.key} check={check} />
          ))}
        </ul>
      )}
    </section>
  );
}

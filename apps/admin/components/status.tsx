import { Tooltip, TooltipContent, TooltipTrigger } from '@sheepfold/ui/components/tooltip';
import { cn } from '@sheepfold/ui/lib/utils';
import {
  FETCH_ERROR_LABELS,
  type FetchErrorKind,
  type RunStatus,
  type SourceHealth,
} from '@sheepfold/domain';
import { CircleCheck, CircleDashed, CircleX, LoaderCircle, TriangleAlert } from 'lucide-react';
import { ago, fullTime } from '@/lib/format';
import { Pill, type PillTone } from './console/pill';

const HEALTH = {
  healthy: { label: '健康', icon: CircleCheck, tone: 'ok' },
  failing: { label: '失败中', icon: TriangleAlert, tone: 'warn' },
  broken: { label: '失效', icon: CircleX, tone: 'bad' },
  pending: { label: '待抓取', icon: CircleDashed, tone: 'default' },
} as const satisfies Record<SourceHealth, { label: string; icon: unknown; tone: PillTone }>;

export const HEALTH_LABELS = Object.fromEntries(
  Object.entries(HEALTH).map(([key, value]) => [key, value.label]),
) as Record<SourceHealth, string>;

export function HealthPill({ health }: { health: SourceHealth }) {
  const { label, icon: Icon, tone } = HEALTH[health];
  return (
    <Pill tone={tone}>
      <Icon />
      {label}
    </Pill>
  );
}

const RUN = {
  succeeded: { label: '成功', icon: CircleCheck, tone: 'ok' },
  failed: { label: '失败', icon: CircleX, tone: 'bad' },
  running: { label: '进行中', icon: LoaderCircle, tone: 'warn' },
} as const satisfies Record<RunStatus, { label: string; icon: unknown; tone: PillTone }>;

export function RunStatusPill({
  status,
  errorKind,
}: {
  status: RunStatus;
  errorKind?: FetchErrorKind | null;
}) {
  const { label, icon: Icon, tone } = RUN[status];
  return (
    <Pill tone={tone}>
      <Icon
        className={status === 'running' ? 'animate-spin motion-reduce:animate-none' : undefined}
      />
      {errorKind ? FETCH_ERROR_LABELS[errorKind] : label}
    </Pill>
  );
}

export function TierBadge({ tier }: { tier: string }) {
  return (
    <span
      className={cn(
        'inline-grid h-5 min-w-5 place-items-center rounded-md px-1 font-mono text-[11px] font-semibold',
        tier === 'S' ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground',
      )}
    >
      {tier}
    </span>
  );
}

export function DomainTags({
  domains,
  names,
}: {
  domains: readonly string[];
  names: Record<string, string>;
}) {
  if (domains.length === 0) return <Pill>综合</Pill>;
  return (
    <span className="flex flex-wrap gap-1">
      {domains.map((domain) => (
        <Pill key={domain} tone="outline">
          {names[domain] ?? domain}
        </Pill>
      ))}
    </span>
  );
}

export function RelativeTime({
  date,
  now,
  className,
}: {
  date: Date | null;
  now?: Date;
  className?: string;
}) {
  if (!date) return <span className="text-subtle-foreground">—</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          dateTime={date.toISOString()}
          suppressHydrationWarning
          className={cn('whitespace-nowrap tabular-nums', className)}
        >
          {ago(date, now)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{fullTime(date)}</TooltipContent>
    </Tooltip>
  );
}

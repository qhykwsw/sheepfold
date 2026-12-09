import { cn } from '@sheepfold/ui/lib/utils';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

const NOTICE = {
  bad: {
    icon: CircleAlert,
    className: 'border-destructive bg-card text-destructive shadow-[3px_3px_0_var(--destructive)]',
  },
  warn: {
    icon: TriangleAlert,
    className: 'border-warn bg-wash text-warn shadow-[3px_3px_0_var(--warn)]',
  },
  info: { icon: Info, className: 'border-foreground bg-card text-muted-foreground shadow-hard-sm' },
};

export function Notice({
  tone = 'info',
  action,
  className,
  children,
}: {
  tone?: keyof typeof NOTICE;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { icon: Icon, className: toneClass } = NOTICE[tone];
  return (
    <div
      role={tone === 'info' ? 'status' : 'alert'}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[14px] border-2 px-3.5 py-2 text-[13px] leading-relaxed font-medium',
        toneClass,
        className,
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={2.5} />
      <div className="min-w-0 flex-[1_1_16rem]">{children}</div>
      {action ? (
        <div className="flex shrink-0 items-center gap-2 text-foreground">{action}</div>
      ) : null}
    </div>
  );
}

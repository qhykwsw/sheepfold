import { topicPath } from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import Link from 'next/link';
import { DOTTED_LIST, FrameCard } from '@/components/frame-card';
import { TopicSparkline } from '@/components/topic-charts';
import { topicTrends } from '@/lib/topics';

export async function TopicMovers({
  title = '话题涨跌',
  exclude,
}: {
  title?: string;
  exclude?: number;
}) {
  const rows = (await topicTrends()).filter(({ topic }) => topic.id !== exclude).slice(0, 7);
  if (rows.length === 0) return null;
  return (
    <FrameCard title={title} titleHref="/trends" aside="全部" href="/trends">
      <ul className={DOTTED_LIST}>
        {rows.map(({ topic, days, change }) => (
          <li
            key={topic.id}
            className="grid grid-cols-[minmax(0,1fr)_4.5rem_3.25rem] items-center gap-3 py-2 text-sm"
          >
            <Link href={topicPath(topic.id)} className="truncate font-bold link-ul">
              {topic.name}
            </Link>
            <TopicSparkline
              data={days}
              tone={change === null ? 'flat' : change >= 0 ? 'rise' : 'fall'}
              className="h-6 w-[4.5rem]"
            />
            <Change value={change} className="text-right text-[0.8125rem]" />
          </li>
        ))}
      </ul>
    </FrameCard>
  );
}

export function Change({ value, className }: { value: number | null; className?: string }) {
  return (
    <span
      className={cn(
        'font-bold tabular-nums',
        value === null ? 'text-subtle-foreground' : value >= 0 ? 'text-rise' : 'text-fall',
        className,
      )}
    >
      {value === null ? '—' : `${value >= 0 ? '+' : '−'}${Math.abs(value)}%`}
    </span>
  );
}

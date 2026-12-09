'use client';

import { topicPath } from '@sheepfold/domain';
import { ChartContainer, ChartTooltip, type ChartConfig } from '@sheepfold/ui/components/chart';
import { useRouter } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { Treemap } from 'recharts';

const config = {} satisfies ChartConfig;

export type RadarTopic = { id: number; name: string; recent: number; change: number | null };

const RADAR_MOBILE_TOPICS = 16;

// 和 Tailwind 的 md 断点对齐
const MOBILE_QUERY = '(max-width: 767px)';
function subscribeMobile(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const HEIGHT = 'h-[24rem] md:h-[28rem]';

const PAD_X = 8;
const PAD_TOP = 6;
const FOOTER = 24;
const MAX_LINES = 5;

function nameLayout(name: string, width: number, height: number, roomy: boolean) {
  const innerWidth = width - PAD_X * 2;
  const innerHeight = height - PAD_TOP - (roomy ? FOOTER : 4);
  const fit = (size: number) => {
    const lineHeight = Math.round(size * 1.3);
    const perLine = Math.floor(innerWidth / size);
    const lines = Math.min(MAX_LINES, Math.floor(innerHeight / lineHeight));
    return { size, lineHeight, perLine, lines };
  };
  for (const size of [13, 12, 11]) {
    const layout = fit(size);
    if (layout.perLine >= 2 && layout.lines >= 1 && layout.perLine * layout.lines >= name.length) {
      return layout;
    }
  }
  const smallest = fit(11);
  return smallest.perLine >= 2 && smallest.lines >= 1 ? smallest : null;
}

function changeText(change: number | null | undefined) {
  if (change === null || change === undefined) return '—';
  return `${change >= 0 ? '+' : '−'}${Math.abs(change)}%`;
}

type CellProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  recent?: number;
  change?: number | null;
  id?: number;
  onOpen: (id: number) => void;
};

function Cell({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  name,
  recent,
  change,
  id,
  onOpen,
}: CellProps) {
  if (!name || id === undefined) return null;
  const tone = change === null || change === undefined ? null : change >= 0 ? 'rise' : 'fall';
  const strength = tone ? Math.min(62, 12 + Math.abs(change ?? 0) * 0.7) : 0;
  const fill = tone
    ? `color-mix(in oklab, var(--${tone}) ${strength}%, var(--background))`
    : 'var(--muted)';
  const roomy = width > 96 && height > 64;
  const layout = nameLayout(name, width, height, roomy);
  return (
    <g onClick={() => onOpen(id)} className="cursor-pointer">
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        stroke="var(--background)"
        strokeWidth={3}
        rx={3}
      />
      {layout ? (
        <foreignObject
          x={x + PAD_X}
          y={y + PAD_TOP}
          width={width - PAD_X * 2}
          height={layout.lines * layout.lineHeight}
          className="pointer-events-none"
        >
          <div
            className="overflow-hidden font-semibold break-all text-foreground"
            style={{
              fontSize: layout.size,
              lineHeight: `${layout.lineHeight}px`,
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: layout.lines,
            }}
          >
            {name}
          </div>
        </foreignObject>
      ) : null}
      {roomy ? (
        <>
          <text
            x={x + PAD_X + 2}
            y={y + height - 10}
            fontSize={12}
            fontWeight={700}
            fill={tone ? `var(--${tone})` : 'var(--subtle-foreground)'}
            className="tabular-nums"
          >
            {changeText(change)}
          </text>
          <text
            x={x + width - PAD_X - 2}
            y={y + height - 10}
            fontSize={11}
            textAnchor="end"
            fill="var(--subtle-foreground)"
            className="tabular-nums"
          >
            {Math.round(recent ?? 0)}
          </text>
        </>
      ) : null}
    </g>
  );
}

function RadarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly { payload?: Partial<RadarTopic> }[];
}) {
  const topic = payload?.[0]?.payload;
  if (!active || !topic?.name) return null;
  const tone =
    topic.change === null || topic.change === undefined
      ? 'text-subtle-foreground'
      : topic.change >= 0
        ? 'text-rise'
        : 'text-fall';
  return (
    <div className="rounded-md border bg-background px-3 py-2 text-xs shadow-md">
      <p className="text-sm font-semibold">{topic.name}</p>
      <p className="mt-1 flex items-baseline gap-3 text-muted-foreground">
        近 7 天讨论度
        <span className="ml-auto font-semibold text-foreground tabular-nums">
          {Math.round(topic.recent ?? 0)}
        </span>
      </p>
      <p className="flex items-baseline gap-3 text-muted-foreground">
        对比前 7 天
        <span className={`ml-auto font-semibold tabular-nums ${tone}`}>
          {changeText(topic.change)}
        </span>
      </p>
    </div>
  );
}

export function TopicRadar({ topics }: { topics: RadarTopic[] }) {
  const router = useRouter();
  // 屏宽要到浏览器里才知道；知道之前先空着，免得画完全部话题又换成手机那一批
  const mobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => null,
  );
  const active = topics.filter((topic) => topic.recent > 0);
  const shown = mobile ? active.slice(0, RADAR_MOBILE_TOPICS) : active;
  // 面积按讨论度开方，免得最大的话题占掉整张图
  const data = shown.map((topic) => ({ ...topic, size: Math.sqrt(topic.recent) }));
  return (
    <>
      {mobile === null ? (
        <div className={HEIGHT} />
      ) : (
        // 跨过断点时整张重挂：图表容器挂好以后再换里面的图或数据，Treemap 不会重画
        <ChartContainer
          key={mobile ? 'mobile' : 'desktop'}
          config={config}
          className={`aspect-auto w-full ${HEIGHT}`}
        >
          <Treemap
            data={data}
            dataKey="size"
            nameKey="name"
            aspectRatio={16 / 9}
            isAnimationActive={false}
            content={<Cell onOpen={(id) => router.push(topicPath(id))} />}
          >
            <ChartTooltip cursor={false} content={<RadarTooltip />} />
          </Treemap>
        </ChartContainer>
      )}
    </>
  );
}

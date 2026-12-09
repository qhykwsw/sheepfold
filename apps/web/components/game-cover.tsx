'use client';

import type { GameImageSource } from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import { useEffect, useRef, useState } from 'react';

export interface CoverGame {
  id: number;
  name: string;
  nameZh: string | null;
  imageUrl: string | null;
  imageSource: GameImageSource | null;
}

const WIDE_RATIO = 1.5;

const SIZES = {
  sm: { title: 'text-[11px] leading-tight', label: 'hidden', pad: 'px-2' },
  md: { title: 'text-sm leading-snug', label: 'text-[10px]', pad: 'px-3' },
  lg: { title: 'text-xl leading-snug md:text-2xl', label: 'text-xs', pad: 'px-5' },
} as const;

function coverSrc(game: CoverGame): string | null {
  if (!game.imageUrl) return null;
  return game.imageSource === 'rawg' ? `/covers/${game.id}` : game.imageUrl;
}

type Shape = 'pending' | 'wide' | 'narrow' | 'failed';

function shapeOf(img: HTMLImageElement): Shape {
  if (img.naturalWidth === 0) return 'failed';
  return img.naturalWidth / img.naturalHeight >= WIDE_RATIO ? 'wide' : 'narrow';
}

export function GameCover({
  game,
  size = 'md',
  className,
}: {
  game: CoverGame;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const src = coverSrc(game);
  const ref = useRef<HTMLImageElement>(null);
  const [shape, setShape] = useState<Shape>(src ? 'pending' : 'failed');

  // 服务端渲染的图可能在水合前就加载完（或失败）了，错过 onLoad，挂载时补看一次
  useEffect(() => {
    const img = ref.current;
    if (img?.complete) setShape(shapeOf(img));
  }, [src]);

  const frame = cn(
    'relative block aspect-[460/215] overflow-hidden rounded-[10px] border-2 border-foreground',
    className,
  );
  if (!src || shape === 'failed') {
    const s = SIZES[size];
    return (
      <span
        className={cn(
          frame,
          'flex flex-col justify-center border-l-2 border-foreground bg-muted text-left',
          s.pad,
        )}
      >
        <span className={cn('line-clamp-2 font-bold text-foreground/80', s.title)}>
          {game.nameZh ?? game.name}
        </span>
        <span className={cn('mt-1 text-subtle-foreground', s.label)}>暂无封面图</span>
      </span>
    );
  }
  return (
    <span className={cn(frame, 'bg-muted')}>
      {shape === 'narrow' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          aria-hidden
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full scale-125 object-cover opacity-60 blur-xl"
        />
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={(event) => setShape(shapeOf(event.currentTarget))}
        onError={() => setShape('failed')}
        className={cn('relative size-full', shape === 'narrow' ? 'object-contain' : 'object-cover')}
      />
    </span>
  );
}

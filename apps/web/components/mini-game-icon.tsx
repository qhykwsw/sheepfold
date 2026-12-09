import { cn } from '@sheepfold/ui/lib/utils';

function initialOf(name: string): string {
  return (name.match(/[\p{L}\p{N}]/u)?.[0] ?? Array.from(name.trim())[0] ?? '').toUpperCase();
}

export function MiniGameIcon({
  name,
  src,
  className,
}: {
  name: string;
  src: string | null;
  className?: string;
}) {
  const shape = cn('shrink-0 rounded-[22%] bg-muted', className);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={cn(shape, 'object-cover')}
    />
  ) : (
    <span
      aria-hidden
      className={cn('flex items-center justify-center font-bold text-muted-foreground', shape)}
    >
      {initialOf(name)}
    </span>
  );
}

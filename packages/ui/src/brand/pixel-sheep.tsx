const MARK = [
  '......XX.XXX....',
  '....XXXXXXXXXX..',
  '....XXXXXXXXXXX.',
  '.XX..XXXXXXXXXXX',
  'XoXX.XXXXXXXXXXX',
  'XXXX.XXXXXXXXXXX',
  'XXXX.XXXXXXXXXXX',
  '.XX..XXXXXXXXXX.',
  '.....XXXXXXXXXX.',
  '......X....X....',
  '......X....X....',
];

const FULL = [
  '.......XX.XX.XX....',
  '.....XXwwXwwXwwXX..',
  '....XwwwwwwwwwwwwX.',
  '.XXXXwwwwwwwwwwwwwX',
  'XXXXXwwwwwwwwwwwwwX',
  'XoXXXwwwwwwwwwwwwwX',
  'XXXXXwwwwwwwwwwwwwX',
  '.XXXXwwwwwwwwwwwwX.',
  '..XXXwwwwwwwwwwwwX.',
  '....XXXXXXXXXXXXX..',
  '.....X.X....X.X....',
  '.....X.X....X.X....',
];

function runsOf(rows: readonly string[], cells: string) {
  const runs: { x: number; y: number; w: number }[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!cells.includes(row[x]!)) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < row.length && cells.includes(row[x]!)) x += 1;
      runs.push({ x: start, y, w: x - start });
    }
  });
  return runs;
}

export function PixelSheep({
  className,
  variant = 'mark',
  wool = 'var(--card)',
  ink = 'currentColor',
  width,
}: {
  className?: string;
  variant?: 'mark' | 'full';
  wool?: string;
  // 分享图里不认 currentColor，要写死
  ink?: string;
  // 分享图里没有样式表，宽度直接写在 svg 上
  width?: number;
}) {
  const rows = variant === 'full' ? FULL : MARK;
  return (
    <svg
      viewBox={`0 0 ${rows[0]!.length} ${rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
      width={width}
      height={width === undefined ? undefined : (width * rows.length) / rows[0]!.length}
    >
      {runsOf(rows, 'wo').map((run) => (
        <rect key={`w${run.x}-${run.y}`} x={run.x} y={run.y} width={run.w} height={1} fill={wool} />
      ))}
      {runsOf(rows, 'X').map((run) => (
        <rect key={`x${run.x}-${run.y}`} x={run.x} y={run.y} width={run.w} height={1} fill={ink} />
      ))}
    </svg>
  );
}

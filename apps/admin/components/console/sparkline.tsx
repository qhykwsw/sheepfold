export function Sparkline({
  values,
  className,
  title,
}: {
  values: number[];
  className?: string;
  title?: string;
}) {
  if (values.length < 2) return <svg className={className} aria-hidden="true" />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * 100;
  const y = (v: number) => 3 + (1 - (v - min) / span) * 26;
  const points = values.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`);
  const last = values.length - 1;
  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path d={`M${points.join(' L')} L100,32 L0,32 Z`} fill="var(--wash)" stroke="none" />
      <polyline
        points={points.slice(0, -1).join(' ')}
        fill="none"
        stroke="var(--foreground)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={points.slice(-2).join(' ')}
        fill="none"
        stroke="var(--foreground)"
        strokeWidth="2"
        strokeDasharray="2 2"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={x(last)}
        x2={x(last)}
        y1={y(values[last]!)}
        y2={y(values[last]!) + 0.01}
        stroke="var(--foreground)"
        strokeWidth="6"
        strokeLinecap="square"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function compactNumber(value: number): string {
  if (value >= 10_000) return `${Number((value / 10_000).toFixed(1)).toLocaleString('en-US')} 万`;
  return value.toLocaleString('en-US');
}

export function priceText(value: number): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  return `¥${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function changeText(change: number): string {
  const percent = change * 100;
  if (Math.abs(percent) < 0.05) return '0.0%';
  const size = Math.abs(percent);
  return `${percent > 0 ? '+' : '−'}${size >= 100 ? Math.round(size) : size.toFixed(1)}%`;
}

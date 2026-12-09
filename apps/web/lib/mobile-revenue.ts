export function roughRevenue(value: number): string {
  // 先取两位有效数字再定单位：9,996 万进位后是 1 亿，不写成"10,000 万"
  const rounded = value > 0 ? Number(value.toPrecision(2)) : value;
  if (rounded >= 1e8) return `${Number((rounded / 1e8).toPrecision(2))} 亿`;
  if (rounded >= 1e4) return `${Number((rounded / 1e4).toPrecision(2)).toLocaleString('en-US')} 万`;
  return `${rounded.toLocaleString('en-US')}`;
}

export const monthLabel = (month: string) =>
  `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`;

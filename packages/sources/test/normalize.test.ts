import { describe, expect, it } from 'vitest';
import { parseDate } from '../src/normalize';

describe('parseDate', () => {
  it('兼容国内站点的中文日期写法，只保留日期', () => {
    expect(parseDate('[2026-09-30]')).toEqual(new Date('2026-09-30T00:00:00Z'));
    expect(parseDate('2026年09月29日')).toEqual(new Date('2026-09-29T00:00:00Z'));
    expect(parseDate('2026-10-26T08:00:00+08:00')).toEqual(new Date('2026-10-26T00:00:00Z'));
    expect(parseDate('不是日期')).toBeNull();
  });
});

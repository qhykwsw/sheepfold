import { describe, expect, it } from 'vitest';
import { resolveMobileRevenueWindow, selectableMonths, shiftMonth } from '../src/mobile-revenue';

describe('收入榜的时间段', () => {
  it('本月至今和上个月同样的天数比，月底按上个月的最后一天', () => {
    expect(resolveMobileRevenueWindow(undefined, '2026-11-26')).toEqual({
      key: 'month',
      from: '2026-11-01',
      to: '2026-11-26',
      previous: { from: '2026-10-01', to: '2026-10-26' },
    });
    expect(resolveMobileRevenueWindow('month', '2026-03-31').previous).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });

  it('昨日和前一天比，整月和前一个整月比，跨年也对', () => {
    expect(resolveMobileRevenueWindow('yesterday', '2026-11-01')).toMatchObject({
      from: '2026-11-01',
      previous: { from: '2026-10-31', to: '2026-10-31' },
    });
    expect(resolveMobileRevenueWindow('last_month', '2026-01-15')).toEqual({
      key: 'last_month',
      from: '2025-12-01',
      to: '2025-12-31',
      previous: { from: '2025-11-01', to: '2025-11-30' },
    });
    expect(resolveMobileRevenueWindow('2026-02', '2026-11-26')).toMatchObject({
      from: '2026-02-01',
      to: '2026-02-28',
      previous: { from: '2026-01-01', to: '2026-01-31' },
    });
    expect(resolveMobileRevenueWindow('2026-11', '2026-11-26').key).toBe('month');
    expect(resolveMobileRevenueWindow('abc', '2026-11-26').key).toBe('month');
  });

  it('可选的整月最多 12 个，不早于有数据的那个月', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(selectableMonths('2025-11-01', '2026-11-26')).toHaveLength(12);
    expect(selectableMonths('2026-09-15', '2026-11-26')).toEqual(['2026-10', '2026-09']);
  });
});

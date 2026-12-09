import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clock, dayLabel, fullTime, longDay } from '../lib/time';

describe('前台的时间一律按北京时间', () => {
  beforeAll(() => vi.stubEnv('TZ', 'UTC'));
  afterEach(() => vi.useRealTimers());

  const at = new Date('2026-11-26T17:30:00Z');

  it('时刻和日期按北京时间格式化', () => {
    // 先确认进程真的在 UTC，否则这个测试在开发机上什么也证明不了
    expect(at.getHours()).toBe(17);
    expect(clock(at)).toBe('01:30');
    expect(fullTime(at)).toBe('2026-11-27 01:30');
    expect(longDay(at)).toBe('11 月 27 日 星期五');
  });

  it('"今天""昨天"按北京时间的日界分', () => {
    vi.useFakeTimers({ now: new Date('2026-11-26T16:30:00Z') });
    expect(dayLabel(new Date('2026-11-26T15:30:00Z'))).toBe('昨天');
    expect(dayLabel(new Date('2026-11-26T16:10:00Z'))).toBe('今天');
    expect(dayLabel(new Date('2026-11-24T16:10:00Z'))).toBe('11 月 25 日');
  });
});

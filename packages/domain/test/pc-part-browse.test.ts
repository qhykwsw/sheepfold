import { describe, expect, it } from 'vitest';
import {
  decidePcPartBrowse,
  PC_PART_BLOCK_PAUSE_HOURS,
  PC_PART_BROWSE_PAGES,
  PC_PART_BROWSE_SLOTS,
  PC_PART_DAILY_PAGE_LIMIT,
  PC_PART_REPEAT_BLOCK_HOURS,
  PC_PART_SESSION_REQUEST_LIMIT,
  PC_PART_TICK_MINUTES,
  pcPartBrowseStarts,
  pcPartStopState,
  type PcPartBrowseInput,
} from '../src/pc-parts';

const DAY = '2026-12-10';
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+08:00`);
const HOUR = 3_600_000;

function input(overrides: Partial<PcPartBrowseInput> = {}): PcPartBrowseInput {
  return {
    now: at('12:00'),
    state: 'ok',
    attemptedAt: null,
    sessionStartedAt: null,
    sessionUntil: null,
    due: 50,
    requests: 0,
    pagesToday: 0,
    ...overrides,
  };
}

describe('截图式采价的场次时刻', () => {
  it('每场的开始时刻落在自己的时段里，离时段结束至少留一次检查的间隔，每天不同', () => {
    const starts = pcPartBrowseStarts(DAY);
    expect(starts).toHaveLength(PC_PART_BROWSE_SLOTS.length);
    starts.forEach((start, index) => {
      const slot = PC_PART_BROWSE_SLOTS[index]!;
      const minutes = (start.getTime() - at('00:00').getTime()) / 60_000;
      expect(minutes).toBeGreaterThanOrEqual(slot.from);
      expect(minutes).toBeLessThanOrEqual(slot.to - PC_PART_TICK_MINUTES);
    });
    expect(pcPartBrowseStarts('2026-12-11').map((d) => d.getUTCMinutes())).not.toEqual(
      starts.map((d) => d.getUTCMinutes()),
    );
  });

  it('同一天的几场落在各自时段里的位置不一样', () => {
    const clustered = Array.from({ length: 60 }, (_, i) => {
      const day = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
      const midnight = new Date(`${day}T00:00:00+08:00`).getTime();
      const spots = pcPartBrowseStarts(day).map((start, index) => {
        const slot = PC_PART_BROWSE_SLOTS[index]!;
        const minutes = (start.getTime() - midnight) / 60_000;
        return (minutes - slot.from) / (slot.to - slot.from - PC_PART_TICK_MINUTES);
      });
      return Math.max(...spots) - Math.min(...spots) < 0.1;
    }).filter(Boolean).length;
    expect(clustered).toBeLessThanOrEqual(3);
  });

  it('四场的页数够每天的上限：每款商品每天都开得到', () => {
    expect(PC_PART_BROWSE_SLOTS.length * PC_PART_BROWSE_PAGES).toBeGreaterThanOrEqual(
      PC_PART_DAILY_PAGE_LIMIT,
    );
  });
});

describe('截图式采价要不要开场', () => {
  const starts = pcPartBrowseStarts(DAY);

  it('到了第一场的时刻就开，之前不开', () => {
    const before = decidePcPartBrowse(input({ now: new Date(starts[0]!.getTime() - 60_000) }));
    expect(before).toMatchObject({ action: 'idle', nextAt: starts[0] });
    const decision = decidePcPartBrowse(input({ now: starts[0]!, requests: 5 }));
    expect(decision).toMatchObject({
      action: 'start',
      manual: false,
      pages: PC_PART_BROWSE_PAGES,
      requests: PC_PART_SESSION_REQUEST_LIMIT,
    });
  });

  it('开过的时段不再开，下一场等下一个时段的时刻', () => {
    const decision = decidePcPartBrowse(
      input({ now: new Date(starts[0]!.getTime() + HOUR), sessionStartedAt: starts[0] }),
    );
    expect(decision).toMatchObject({ action: 'idle', nextAt: starts[1] });
  });

  it('错过的时段不补：在下一个时段里照它自己的时刻开', () => {
    const now = new Date(starts[2]!.getTime() + 60_000);
    const decision = decidePcPartBrowse(
      input({ now, sessionStartedAt: new Date(now.getTime() - 20 * HOUR) }),
    );
    expect(decision).toMatchObject({ action: 'start' });
    const late = decidePcPartBrowse(input({ now: at('22:30'), sessionStartedAt: starts[2] }));
    expect(late).toMatchObject({ action: 'idle', reason: '今天的场次都开过了' });
  });

  it('上一场还没结束不开', () => {
    expect(
      decidePcPartBrowse(
        input({ now: starts[1]!, sessionUntil: new Date(starts[1]!.getTime() + 60_000) }),
      ),
    ).toMatchObject({ action: 'idle', reason: '上一场还没结束' });
  });

  it('首次被拦：停够时间以前不开，停够以后照常开', () => {
    const blockedAt = new Date(starts[0]!.getTime() + 10 * 60_000);
    const base = { state: 'blocked' as const, attemptedAt: blockedAt, sessionStartedAt: starts[0] };
    expect(
      decidePcPartBrowse(input({ ...base, now: new Date(starts[1]!.getTime() + 60_000) })),
    ).toMatchObject({
      action: 'idle',
      nextAt: new Date(blockedAt.getTime() + PC_PART_BLOCK_PAUSE_HOURS * HOUR),
    });
    const resumed = new Date(blockedAt.getTime() + PC_PART_BLOCK_PAUSE_HOURS * HOUR);
    const slot = starts.findIndex((start) => start >= resumed);
    expect(decidePcPartBrowse(input({ ...base, now: starts[slot]! }))).toMatchObject({
      action: 'start',
    });
  });

  it('登录态失效、暂停中不开，等人恢复；手动开也不开', () => {
    for (const state of ['login_required', 'paused'] as const) {
      expect(decidePcPartBrowse(input({ state, now: starts[1]! }))).toMatchObject({
        action: 'idle',
      });
      expect(decidePcPartBrowse(input({ state, manual: {} }))).toMatchObject({ action: 'idle' });
    }
  });

  it('手动开不看时段，最多开 limit 页；今天开满了、没有要看的就不开', () => {
    expect(
      decidePcPartBrowse(input({ now: at('08:00'), manual: { limit: 3 }, requests: 9 })),
    ).toMatchObject({
      action: 'start',
      manual: true,
      pages: 3,
      requests: 3,
    });
    expect(
      decidePcPartBrowse(input({ now: starts[1]!, pagesToday: PC_PART_DAILY_PAGE_LIMIT })),
    ).toMatchObject({ action: 'idle' });
    expect(decidePcPartBrowse(input({ now: starts[1]!, due: 0 }))).toMatchObject({
      action: 'idle',
    });
  });
});

describe('场次停下以后平台的状态', () => {
  const now = at('15:00');

  it('首次被拦冷却，24 小时内又被拦就暂停，隔得久的照样只冷却', () => {
    expect(pcPartStopState('rate_limited', null, now)).toBe('blocked');
    expect(pcPartStopState('captcha', new Date(now.getTime() - 2 * HOUR), now)).toBe('paused');
    expect(
      pcPartStopState(
        'unknown_page',
        new Date(now.getTime() - (PC_PART_REPEAT_BLOCK_HOURS + 1) * HOUR),
        now,
      ),
    ).toBe('blocked');
  });

  it('被警告直接暂停，要求登录等人登录，本机故障不改平台状态', () => {
    expect(pcPartStopState('warned', null, now)).toBe('paused');
    expect(pcPartStopState('logged_out', null, now)).toBe('login_required');
    expect(pcPartStopState('infra', new Date(now.getTime() - HOUR), now)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  dayRange,
  isOfficialRelease,
  previousWeekStart,
  reportTime,
  shanghaiDay,
  shiftDay,
  summarizeEvent,
} from '../src';

describe('reportTime', () => {
  const discovered = new Date('2026-10-26T10:05:00Z');

  it('发布时间可信时用发布时间，包括首次接入信源时抓到的较早条目', () => {
    expect(reportTime(new Date('2026-10-26T10:00:00Z'), discovered)).toEqual(
      new Date('2026-10-26T10:00:00Z'),
    );
    expect(reportTime(new Date('2026-10-24T08:30:00Z'), discovered)).toEqual(
      new Date('2026-10-24T08:30:00Z'),
    );
  });

  it('缺失或只有日期时用发现时间', () => {
    expect(reportTime(null, discovered)).toEqual(discovered);
    expect(reportTime(new Date('2026-10-26T00:00:00Z'), discovered)).toEqual(discovered);
    expect(reportTime(new Date('2026-10-26T00:00:00+08:00'), discovered)).toEqual(discovered);
  });
});

describe('isOfficialRelease', () => {
  const handles = new Set(['openai']);

  it('官方类信源，或 X 上来自官方账号的帖子', () => {
    expect(isOfficialRelease('official', 'https://openai.com/index/x', handles)).toBe(true);
    expect(isOfficialRelease('social', 'https://x.com/OpenAI/status/1', handles)).toBe(true);
    expect(isOfficialRelease('social', 'https://x.com/someone/status/1', handles)).toBe(false);
    expect(isOfficialRelease('media', 'https://www.ithome.com/0/1.htm', handles)).toBe(false);
  });
});

describe('summarizeEvent', () => {
  const base = { summaryZh: null, domains: ['ai'], tier: 'B' as const, isOfficial: false };
  const at = (h: number) => new Date(Date.UTC(2026, 9, 26, h));

  it('首报取最早条目；代表标题优先取官方发布', () => {
    const summary = summarizeEvent([
      { ...base, itemId: 2, sourceId: 20, titleZh: '媒体报道', importance: 80, reportAt: at(10) },
      { ...base, itemId: 1, sourceId: 10, titleZh: 'KOL 爆料', importance: 60, reportAt: at(8) },
      {
        ...base,
        itemId: 3,
        sourceId: 30,
        titleZh: '官方公告',
        importance: 90,
        reportAt: at(12),
        isOfficial: true,
        tier: 'S',
        domains: ['ai', 'game'],
      },
      { ...base, itemId: 4, sourceId: 20, titleZh: '媒体跟进', importance: 50, reportAt: at(14) },
    ]);
    expect(summary).toMatchObject({
      titleZh: '官方公告',
      firstReportItemId: 1,
      firstReportedAt: at(8),
      officialItemId: 3,
      officialAt: at(12),
      importance: 90,
      bestTier: 'S',
      domains: ['ai', 'game'],
      itemCount: 4,
      sourceCount: 3,
      lastItemAt: at(14),
    });
  });

  it('没有官方发布时取重要度最高的条目作代表', () => {
    const summary = summarizeEvent([
      { ...base, itemId: 1, sourceId: 10, titleZh: '一般报道', importance: 50, reportAt: at(8) },
      { ...base, itemId: 2, sourceId: 20, titleZh: '深度报道', importance: 75, reportAt: at(9) },
    ]);
    expect(summary).toMatchObject({ titleZh: '深度报道', officialItemId: null });
  });
});

describe('北京时间切日', () => {
  it('按 +08:00 计算日期与起止时刻', () => {
    expect(shanghaiDay(new Date('2026-10-25T16:30:00Z'))).toBe('2026-10-26');
    expect(dayRange('2026-10-26')).toEqual({
      from: new Date('2026-10-25T16:00:00Z'),
      to: new Date('2026-10-26T16:00:00Z'),
    });
    expect(shiftDay('2026-11-01', -1)).toBe('2026-10-31');
  });
});

describe('previousWeekStart', () => {
  it('取上一个完整自然周的周一', () => {
    expect(previousWeekStart('2026-10-26')).toBe('2026-10-19');
    expect(previousWeekStart('2026-11-01')).toBe('2026-10-19');
    expect(previousWeekStart('2026-11-02')).toBe('2026-10-26');
  });
});

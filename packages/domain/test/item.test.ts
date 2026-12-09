import { describe, expect, it } from 'vitest';
import { initialStage, isFeedExcerpt, resolveItemDomains } from '../src';

describe('initialStage', () => {
  const now = new Date('2026-10-26T10:00:00Z');

  it('发布超过 7 天的历史存档跳过处理', () => {
    expect(initialStage(new Date('2026-10-25T10:00:00Z'), now)).toBe('extract');
    expect(initialStage(new Date('2026-10-01T10:00:00Z'), now)).toBe('skipped');
  });

  it('没有发布时间的条目，只在信源首次抓取时跳过', () => {
    expect(initialStage(null, now, true)).toBe('skipped');
    expect(initialStage(null, now, false)).toBe('extract');
  });
});

describe('resolveItemDomains', () => {
  it('单领域专属信源直接继承，多领域在其中选、没选时都算，综合信源以判断为准', () => {
    expect(resolveItemDomains(['ai'], [])).toEqual(['ai']);
    expect(resolveItemDomains(['ai', 'game'], ['game', 'medical'])).toEqual(['game']);
    expect(resolveItemDomains(['ai', 'game'], [])).toEqual(['ai', 'game']);
    expect(resolveItemDomains([], ['game'])).toEqual(['game']);
    expect(resolveItemDomains([], [])).toEqual([]);
  });
});

describe('isFeedExcerpt', () => {
  const feed = (body: string, sourceType: 'media' | 'social' = 'media') =>
    isFeedExcerpt({ body, bodySource: 'feed', sourceType });

  it('原网页取不到、信源只给了开头一段的算摘录：半句话断开或以省略号结尾', () => {
    expect(
      feed(
        '促使冯骥写下这篇文章的，是近期发生在游戏行业和AI领域的几件事。一方面，《GTA6》刷新了娱乐产品的销',
      ),
    ).toBe(true);
    expect(feed('The Streamer’s Alt Account Labyrinth will launch on January 29 […]')).toBe(true);
    expect(feed('索尼公布了 12 月的会免名单……')).toBe(true);
    expect(
      feed(
        'How to complete the President’s Bunker mission in GTA 6…\n\n[Source](https://www.videogameschronicle.com/guide/x/)',
      ),
    ).toBe(true);
  });

  it('完整的短讯、取到原网页的、社媒和长正文都不算', () => {
    expect(feed('《幻兽帕鲁》今日更新 1.2 版本，新增两张地图。')).toBe(false);
    // 游侠网订阅内容末尾多出的"0"
    expect(feed('更新修复了许多 Bug，不妨先尝试上述方法。\n\n0')).toBe(false);
    expect(feed('**你首发会抓什么怪物开局？评论区聊聊你的计划！**\n\n0')).toBe(false);
    expect(feed('相关阅读：《[小米 YU7 交付破 10 万辆](https://www.ithome.com/0/1.htm)》')).toBe(
      false,
    );
    expect(feed('今天发了新模型，大家试试', 'social')).toBe(false);
    expect(feed('一'.repeat(700))).toBe(false);
    expect(isFeedExcerpt({ body: '半句话', bodySource: 'extracted', sourceType: 'media' })).toBe(
      false,
    );
  });
});

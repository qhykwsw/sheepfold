import { describe, expect, it } from 'vitest';
import { pickTrendTopics } from '../src/topic';

const topic = (id: string, ...domains: string[]) => ({ id, domains });

describe('pickTrendTopics', () => {
  it('每个领域先各取讨论度最高的一个，再按讨论度补齐，保持原来的顺序', () => {
    const ranked = [
      topic('g1', 'game'),
      topic('g2', 'game'),
      topic('g3', 'game'),
      topic('a1', 'ai'),
    ];
    expect(pickTrendTopics(ranked, ['ai', 'game'], 3).map((t) => t.id)).toEqual(['g1', 'g2', 'a1']);
  });

  it('某个领域没有够格的话题时由别的领域补齐', () => {
    const ranked = [topic('g1', 'game'), topic('g2', 'game'), topic('g3', 'game')];
    expect(pickTrendTopics(ranked, ['ai', 'game'], 3).map((t) => t.id)).toEqual(['g1', 'g2', 'g3']);
  });

  it('领域比要写的篇数多时每个领域仍各一个', () => {
    const ranked = [topic('g1', 'game'), topic('a1', 'ai'), topic('m1', 'med'), topic('t1', 'tv')];
    expect(pickTrendTopics(ranked, ['ai', 'game', 'med', 'tv'], 3)).toHaveLength(4);
  });
});

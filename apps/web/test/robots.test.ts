import { describe, expect, it } from 'vitest';
import robots from '../app/robots';

describe('robots.txt', () => {
  const rules = [robots().rules].flat();
  const rulesFor = (agent: string) => rules.find((rule) => [rule.userAgent].flat().includes(agent));

  it('条目页和搜索不让收录，其余照常', () => {
    const everyone = rulesFor('*');
    expect(everyone?.allow).toBe('/');
    expect(everyone?.disallow).toEqual(['/items/', '/search']);
  });

  it('AI 训练爬虫整站禁止', () => {
    for (const agent of ['GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'Bytespider']) {
      expect(rulesFor(agent)?.disallow).toBe('/');
    }
  });
});

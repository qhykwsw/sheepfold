import { canonicalItemKey } from '@sheepfold/domain';
import { describe, expect, it } from 'vitest';
import { normalizeArxiv } from '../src/arxiv';

describe('arXiv', () => {
  const entry = (announce: string, categories: string[]) => ({
    url: 'https://arxiv.org/abs/2610.31670',
    title: 'Paper',
    summary: `arXiv:2610.31670v1 Announce Type: ${announce} \nAbstract: ...`,
    raw: { categories: categories.map((name) => ({ name })) },
  });

  it('跳过旧论文的版本更新，学科分类记为标签', () => {
    const entries = normalizeArxiv([
      entry('new', ['cs.AI', 'cs.CL']),
      entry('cross', ['cs.CV', 'cs.AI']),
      entry('replace', ['cs.AI']),
      entry('replace-cross', ['cs.LG']),
    ]);
    expect(entries.map((e) => e.tags)).toEqual([
      ['cs.AI', 'cs.CL'],
      ['cs.CV', 'cs.AI'],
    ]);
  });

  it('同一篇论文不论版本、摘要页还是 PDF，都识别为同一个键', () => {
    expect(canonicalItemKey('https://arxiv.org/abs/2610.31670')).toBe('arxiv:2610.31670');
    expect(canonicalItemKey('https://arxiv.org/pdf/2610.31670v2')).toBe('arxiv:2610.31670');
    expect(canonicalItemKey('https://openai.com/index/gpt-6')).toBeNull();
  });
});

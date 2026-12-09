import { describe, expect, it } from 'vitest';
import { balanceByDomain, domainFloor } from '../src/balance';

type Row = { id: string; domains: string[] };
const row = (id: string, ...domains: string[]): Row => ({ id, domains });
const ids = (rows: Row[]) => rows.map((r) => r.id);
const DOMAINS = ['ai', 'game'];
const balance = (rows: Row[], limit?: number) =>
  ids(balanceByDomain(rows, (r) => r.domains, DOMAINS, limit));

describe('balanceByDomain', () => {
  it('两个领域时前 3 个里每个领域至少 1 个、前 6 个里至少 2 个，其余照讨论度', () => {
    expect(domainFloor(3, 2)).toBe(1);
    expect(domainFloor(6, 2)).toBe(2);
    const rows = [
      ...['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].map((id) => row(id, 'game')),
      row('a1', 'ai'),
      row('a2', 'ai'),
    ];
    expect(balance(rows, 6)).toEqual(['g1', 'g2', 'a1', 'g3', 'g4', 'a2']);
  });

  it('本来就够保底时顺序不变', () => {
    const rows = [row('a1', 'ai'), row('g1', 'game'), row('g2', 'game'), row('a2', 'ai')];
    expect(balance(rows)).toEqual(['a1', 'g1', 'g2', 'a2']);
  });

  it('同属两个领域的同时计入两个领域', () => {
    const rows = [row('g1', 'game'), row('g2', 'game'), row('x', 'ai', 'game'), row('a1', 'ai')];
    expect(balance(rows, 3)).toEqual(['g1', 'g2', 'x']);
  });

  it('某个领域不够数时有多少放多少，剩下的位置给别的领域', () => {
    const rows = [...['g1', 'g2', 'g3', 'g4', 'g5'].map((id) => row(id, 'game')), row('a1', 'ai')];
    expect(balance(rows)).toEqual(['g1', 'g2', 'a1', 'g3', 'g4', 'g5']);
  });

  it('三个领域时同一个检查点两个领域都缺，提前补上', () => {
    const rows = [
      ...['g1', 'g2', 'g3', 'g4'].map((id) => row(id, 'game')),
      row('a1', 'ai'),
      row('m1', 'med'),
    ];
    const order = ids(balanceByDomain(rows, (r) => r.domains, ['ai', 'game', 'med'], 4));
    expect(order).toEqual(['g1', 'g2', 'a1', 'm1']);
  });
});

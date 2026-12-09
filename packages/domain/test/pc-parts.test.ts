import { describe, expect, it } from 'vitest';
import {
  parsePcPartListingUrl,
  pcPartChange,
  pcPartListingUrl,
  pcPartNameKey,
  pcPartPriceStats,
  pcPartShopProblem,
} from '../src/pc-parts';

describe('配件行情', () => {
  it('只认京东主站的商品链接', () => {
    expect(parsePcPartListingUrl('https://item.jd.com/100012043978.html?extra=1')).toEqual({
      platform: 'jd',
      itemId: '100012043978',
    });
    expect(parsePcPartListingUrl('https://item.m.jd.com/product/100012043978.html')).toEqual({
      platform: 'jd',
      itemId: '100012043978',
    });
    expect(parsePcPartListingUrl('https://npcitem.jd.hk/100012043978.html')).toBeNull();
    expect(parsePcPartListingUrl('https://detail.tmall.com/item.htm?id=681773046402')).toBeNull();
    expect(pcPartListingUrl({ platform: 'jd', itemId: '100012043978' })).toBe(
      'https://item.jd.com/100012043978.html',
    );
  });

  it('京东只收自营', () => {
    expect(pcPartShopProblem('jd', 'AMD京东自营旗舰店')).toBeNull();
    expect(pcPartShopProblem('jd', '七彩虹显卡旗舰店')).toContain('不是京东自营');
    expect(pcPartShopProblem('jd', null)).toContain('没读到');
  });

  it('型号名统一空白、大小写和全半角后比较', () => {
    expect(pcPartNameKey('RTX 5060 Ti 16GB')).toBe(pcPartNameKey('rtx5060ti16gb'));
    expect(pcPartNameKey('DDR5 6000 32G（16G×2）')).toBe(pcPartNameKey('DDR5 6000 32G(16G×2)'));
  });

  it('涨跌拿最新的价和 N 天前（往前最多再找几天）的价比', () => {
    const series = [
      { day: '2026-10-25', price: 1000 },
      { day: '2026-11-18', price: 1100 },
      { day: '2026-11-25', price: 1210 },
    ];
    expect(pcPartChange(series, 7)).toBeCloseTo(0.1);
    expect(pcPartChange(series, 30)).toBeCloseTo(0.21);
    expect(pcPartChange([{ day: '2026-10-01', price: 900 }, ...series.slice(2)], 30)).toBeNull();
    expect(pcPartChange([], 7)).toBeNull();
  });
});

describe('详情页的价格说明', () => {
  const series = (prices: number[]) =>
    prices.map((price, index) => ({
      day: new Date(Date.UTC(2026, 5, 1 + index)).toISOString().slice(0, 10),
      price,
    }));

  it('最高、最低取一样的里最近的那天；当前价低于近 6 个月多少的日子', () => {
    const points = series([300, 200, 300, 250, 200, 280]);
    const stats = pcPartPriceStats(points, points.at(-1)!);
    expect(stats).toMatchObject({
      highest: { day: '2026-06-03', price: 300 },
      lowest: { day: '2026-06-05', price: 200 },
    });
    expect(stats!.belowShare).toBeCloseTo(2 / 6);
    expect(pcPartPriceStats(points, null)!.belowShare).toBeNull();
    expect(pcPartPriceStats(points.slice(0, 1), points[0]!)).toBeNull();
  });

  it('618、双11 取曲线里最近一次那段日子最低的到手价', () => {
    const points = [
      { day: '2025-11-05', price: 900 },
      { day: '2026-06-10', price: 1000 },
      { day: '2026-06-18', price: 950 },
      { day: '2026-06-19', price: 800 },
      { day: '2026-09-01', price: 1100 },
    ];
    expect(pcPartPriceStats(points, points.at(-1)!)!.promos).toEqual([
      { label: '618', day: '2026-06-18', price: 950 },
      { label: '双11', day: '2025-11-05', price: 900 },
    ]);
  });
});

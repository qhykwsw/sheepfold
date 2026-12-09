import { describe, expect, it } from 'vitest';
import { earningsListings, ExtractedEarnings, formatAmount, verifyEarnings } from '../src/earnings';

const RELEASE = `Bilibili Inc. Announces Third Quarter 2026 Financial Results
Total net revenues were RMB8.32 billion (US$1,168.9 million), representing an increase of 8% year over year.
Mobile games revenues were RMB1.41 billion, representing a decrease of 7% year over year.
Net profit was RMB504.4 million, compared with RMB469.4 million in the same period of 2025.`;

const extracted = (overrides: Record<string, unknown> = {}) =>
  ExtractedEarnings.parse({
    isEarningsReport: true,
    periodEnd: '2026-09-30',
    periodLabel: '2026 年第三季度',
    currency: 'CNY',
    revenue: { amount: '8.32', unit: 'billion', yoy: '8' },
    netIncome: { amount: '504.4', unit: 'million', previous: '469.4' },
    segmentRevenue: {
      label: '移动游戏',
      amount: '1.41',
      unit: 'billion',
      yoy: '7',
      yoyNegative: true,
    },
    summaryZh: '营收 83.2 亿元，同比增长 8%。',
    keyPoints: ['广告收入增长 20%'],
    ...overrides,
  });

const disclosedAt = new Date('2026-11-24T10:00:00Z');

describe('verifyEarnings', () => {
  it('原文里找得到的数字换算成元；同比用原文写的，原文没写、金额够精确时自己算', () => {
    const facts = verifyEarnings(extracted(), RELEASE, disclosedAt);
    expect(facts?.revenue).toEqual({ value: 8.32e9, previous: null, yoy: 8 });
    expect(facts?.netIncome?.value).toBe(504.4e6);
    expect(facts?.netIncome?.yoy).toBeCloseTo(7.456, 2);
    expect(facts?.segmentRevenue).toMatchObject({ label: '移动游戏', value: 1.41e9, yoy: -7 });
  });

  it('金额是四舍五入过的，同比不自己算：用原文写的，原文没写就没有', () => {
    const text =
      'Net revenues were RMB30.6 billion, an increase of 6.1% compared with RMB28.8 billion. ' +
      'Games net revenues were RMB25.7 billion, compared with RMB24.0 billion. ' +
      'Net income was RMB10.7 billion, a decrease of 2.4% from RMB11.0 billion.';
    const facts = verifyEarnings(
      extracted({
        revenue: { amount: '30.6', unit: 'billion', previous: '28.8', yoy: '6.1' },
        segmentRevenue: { label: '游戏', amount: '25.7', unit: 'billion', previous: '24.0' },
        // 模型把方向标反了，看两个数谁大
        netIncome: { amount: '10.7', unit: 'billion', previous: '11.0', yoy: '2.4' },
      }),
      text,
      disclosedAt,
    );
    expect(facts?.revenue?.yoy).toBe(6.1);
    expect(facts?.segmentRevenue).toMatchObject({ value: 25.7e9, previous: 24e9, yoy: null });
    expect(facts?.netIncome?.yoy).toBe(-2.4);
  });

  it('原文里找不到的数字丢掉，不把模型编的当成披露的', () => {
    const facts = verifyEarnings(
      extracted({
        revenue: { amount: '8.35', unit: 'billion', yoy: '8' },
        // 04.4 只是原文 504.4 的一部分，不算找到
        netIncome: { amount: '04.4', unit: 'million' },
        segmentRevenue: { label: '移动游戏', amount: '1.41', unit: 'billion', yoy: '9' },
      }),
      RELEASE,
      disclosedAt,
    );
    expect(facts?.revenue).toBeNull();
    expect(facts?.netIncome).toBeNull();
    expect(facts?.segmentRevenue).toMatchObject({ value: 1.41e9, yoy: null });
  });

  it('千分位、亏损和上年同期亏损', () => {
    const text =
      '营业收入 1,234,567,890.12 元，归属于上市公司股东的净利润 -45,678,901.23 元，上年同期 -12,345,678.90 元';
    const facts = verifyEarnings(
      extracted({
        revenue: { amount: '1,234,567,890.12', unit: 'one' },
        netIncome: {
          amount: '45,678,901.23',
          unit: 'one',
          negative: true,
          previous: '12,345,678.90',
          previousNegative: true,
        },
        segmentRevenue: null,
      }),
      text,
      disclosedAt,
    );
    expect(facts?.revenue?.value).toBe(1234567890.12);
    expect(facts?.netIncome).toEqual({ value: -45678901.23, previous: -12345678.9, yoy: null });
  });

  it('由盈转亏的不算同比', () => {
    const text = '母公司擁有人應佔（虧損）／溢利 (204,097) 213,150';
    const facts = verifyEarnings(
      extracted({
        revenue: null,
        segmentRevenue: null,
        netIncome: { amount: '204,097', unit: 'thousand', negative: true, previous: '213,150' },
      }),
      text,
      disclosedAt,
    );
    expect(facts?.netIncome).toEqual({ value: -204097000, previous: 213150000, yoy: null });
  });

  it('不是财报、没有报告期、报告期晚于披露日的都不要', () => {
    expect(verifyEarnings(extracted({ isEarningsReport: false }), RELEASE, disclosedAt)).toBeNull();
    expect(verifyEarnings(extracted({ periodEnd: null }), RELEASE, disclosedAt)).toBeNull();
    expect(verifyEarnings(extracted({ periodEnd: '2026-12-31' }), RELEASE, disclosedAt)).toBeNull();
    expect(verifyEarnings(extracted({ periodEnd: '2024-09-30' }), RELEASE, disclosedAt)).toBeNull();
  });
});

describe('ExtractedEarnings', () => {
  it('不是财报时模型把其余字段都写成 null，某一项写成空壳，都能读', () => {
    const parsed = ExtractedEarnings.parse({
      isEarningsReport: true,
      periodEnd: '2026-09-30',
      periodLabel: '2026 年第三季度',
      currency: 'USD',
      revenue: { amount: null, unit: null },
      netIncome: { amount: '12.5', unit: 'million' },
      segmentRevenue: null,
      summaryZh: null,
      keyPoints: null,
    });
    expect(parsed).toMatchObject({ revenue: null, summaryZh: '', keyPoints: [] });
    expect(parsed.netIncome?.amount).toBe('12.5');
    expect(
      ExtractedEarnings.parse({ isEarningsReport: false, summaryZh: null, keyPoints: null })
        .isEarningsReport,
    ).toBe(false);
  });
});

describe('formatAmount', () => {
  it('写成亿、万，亏损带负号', () => {
    expect(formatAmount(8.32e9, 'CNY')).toBe('83.2 亿元');
    expect(formatAmount(504.4e6, 'CNY')).toBe('5.04 亿元');
    expect(formatAmount(1.299e9, 'USD')).toBe('13 亿美元');
    expect(formatAmount(-45_678_901, 'CNY')).toBe('−4,568 万元');
    expect(formatAmount(3.2e12, 'JPY')).toBe('3.2 万亿日元');
  });
});

describe('earningsListings', () => {
  it('两地上市的公司有两条，没有上市代码的不算；带上领域和重点业务', () => {
    expect(
      earningsListings([
        {
          slug: 'netease',
          name: '网易',
          domain: 'game',
          earningsSegment: '游戏业务',
          accounts: { x: [], hk: '09999', sec: '0001110646', us: 'NTES' },
        },
        {
          slug: 'iflytek',
          name: '科大讯飞',
          domain: 'ai',
          accounts: { x: [], cn: { code: '002230', orgId: '9900004565' } },
        },
        { slug: 'mihoyo', name: '米哈游', domain: 'game', accounts: { x: ['mihoyo'] } },
      ]),
    ).toEqual([
      {
        company: 'netease',
        name: '网易',
        domain: 'game',
        segment: '游戏业务',
        market: 'us',
        code: '0001110646',
        ticker: 'NTES',
      },
      {
        company: 'netease',
        name: '网易',
        domain: 'game',
        segment: '游戏业务',
        market: 'hk',
        code: '09999',
      },
      {
        company: 'iflytek',
        name: '科大讯飞',
        domain: 'ai',
        market: 'cn',
        code: '002230',
        orgId: '9900004565',
      },
    ]);
  });
});

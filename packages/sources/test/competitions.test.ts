import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseDatafountainCompetitions,
  parseDevpostCompetitions,
  parseEvalaiCompetitions,
  parseKaggleCompetitions,
  parseTianchiCompetitions,
  parseXfyunCompetitions,
  parseZindiCompetitions,
} from '../src/columns/competitions';
import { SourceFetchError } from '../src/errors';

const fixture = (platform: string) =>
  readFileSync(new URL(`fixtures/competitions/${platform}.json`, import.meta.url), 'utf8');
const NOW = new Date('2026-11-26T12:00:00Z');
const iso = (date: Date | null) => date?.toISOString() ?? null;

describe('AI 比赛：Kaggle', () => {
  it('不收 Getting Started 的入门赛，奖金和报名截止照接口给的', () => {
    const list = parseKaggleCompetitions(fixture('kaggle'), NOW);
    expect(list.map((c) => c.externalId)).toEqual(['santa-2026', 'playground-series-s6e11']);
    expect(list[0]).toMatchObject({
      source: 'kaggle',
      name: 'Santa 2026 - The Elf Calculator',
      kind: 'algorithm',
      organizer: 'Kaggle',
      platform: 'Kaggle',
      url: 'https://www.kaggle.com/competitions/santa-2026',
      topics: ['Optimization', 'Holidays and Cultural Events'],
      summaryZh: null,
      prize: '$50,000',
      prizeUsd: 50000,
      restrictions: null,
      needsReview: null,
    });
    expect(iso(list[0]!.registrationDeadline)).toBe('2027-01-21T23:59:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2027-01-28T23:59:00.000Z');
    expect(list[1]).toMatchObject({ prize: '周边', prizeUsd: null, registrationDeadline: null });
    expect(iso(list[1]!.submissionDeadline)).toBe('2026-11-30T23:59:00.000Z');
  });

  it('过了报名截止就不收，哪怕还能提交', () => {
    expect(parseKaggleCompetitions(fixture('kaggle'), new Date('2027-01-25T00:00:00Z'))).toEqual(
      [],
    );
  });
});

describe('AI 比赛：天池', () => {
  it('时间按北京时间，奖金按币种，不收常驻的学习赛', () => {
    const list = parseTianchiCompetitions(fixture('tianchi'), NOW);
    expect(list.map((c) => c.name)).toEqual(['2026 Qoder 高校创造力大赛', '余震预测技术国际大赛']);
    expect(list[0]).toMatchObject({
      externalId: '532536',
      url: 'https://tianchi.aliyun.com/competition/entrance/532536',
      platform: '天池',
      topics: ['信息技术', '教育'],
      prize: '¥88,500',
      prizeUsd: 12292,
    });
    expect(iso(list[0]!.startsAt)).toBe('2026-10-28T16:00:00.000Z');
    expect(iso(list[0]!.registrationDeadline)).toBe('2026-11-30T10:00:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2026-12-15T10:00:00.000Z');
    expect(list[0]!.summaryZh).toMatch(/^2026 Qoder 高校创造力大赛面向全国在校大学生/);
    expect([...list[0]!.summaryZh!]).toHaveLength(101);
    expect(list[1]).toMatchObject({ prize: '$30,000', prizeUsd: 30000 });
    expect(iso(list[1]!.submissionDeadline)).toBe('2026-12-20T15:59:59.000Z');
  });

  it('系列赛拆成赛道，报名已结束的不收', () => {
    const race = (raceId: number, raceListStatus: number | null) => ({
      raceId,
      name: `赛道 ${raceId}`,
      isSeries: 0,
      raceListStatus,
      raceStartTime: '2026-08-06 00:00:00',
      raceEndTime: '2026-12-31 23:59:59',
      bonus: 100000,
      currency: 0,
      tagsList: [{ tagNameCn: '\u200c机器人' }],
    });
    const series = { ...race(41, null), isSeries: 1, trackList: [race(1, 0), race(2, 2)] };
    const body = JSON.stringify({ data: { total: 2, list: [series, race(1, 0)] } });
    const list = parseTianchiCompetitions(body, NOW);
    expect(list.map((c) => c.externalId)).toEqual(['1']);
    expect(list[0]!.topics).toEqual(['机器人']);
  });
});

describe('AI 比赛：讯飞开放平台', () => {
  it('不收练手赛，奖金单位是万元，占位日期当没有', () => {
    const list = parseXfyunCompetitions(fixture('xfyun'), new Date('2026-09-01T00:00:00Z'));
    expect(list.map((c) => c.externalId)).toEqual(['Spark-X25', 'SourceSTC']);
    expect(list[0]).toMatchObject({
      name: 'Spark-X2.5端侧模型创新挑战赛',
      organizer: '词元星火科技有限公司',
      url: 'https://challenge.xfyun.cn/topic/info?type=Spark-X25',
      topics: ['办公'],
      prize: '¥100,000',
      prizeUsd: 13889,
    });
    expect(iso(list[0]!.startsAt)).toBe('2026-09-10T16:00:00.000Z');
    expect(iso(list[0]!.registrationDeadline)).toBe('2026-11-10T09:00:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2026-11-10T15:59:59.000Z');
    expect(list[1]).toMatchObject({ name: '声纹迷雾复杂场景说话人确认挑战赛', prize: '¥10,000' });
    expect(iso(list[1]!.submissionDeadline)).toBe('2026-10-24T15:59:59.000Z');
  });

  it('报名都截止了就是空的', () => {
    expect(parseXfyunCompetitions(fixture('xfyun'), NOW)).toEqual([]);
  });
});

describe('AI 比赛：Devpost', () => {
  it('截止按太平洋时间结束那天的 23:59，不收只对受邀者开放的', () => {
    const list = parseDevpostCompetitions(fixture('devpost'), NOW);
    expect(list.map((c) => c.name)).toEqual(['#BuildHybridAI 2026', 'Open Agentic Web Challenge']);
    expect(list[0]).toMatchObject({
      externalId: '31808',
      kind: 'hackathon',
      organizer: 'Google',
      url: 'https://firebasehybridaihackathon.devpost.com/',
      topics: ['Machine Learning/AI', 'Mobile', 'Web'],
      prize: '$30,000',
      prizeUsd: 30000,
      registrationDeadline: null,
    });
    expect(iso(list[0]!.startsAt)).toBe('2026-11-11T08:00:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2026-12-01T07:59:00.000Z');
    expect(iso(list[1]!.submissionDeadline)).toBe('2027-01-12T07:59:00.000Z');
  });

  const hackathon = (id: number, dates: string, prize: string, other = 0) => ({
    id,
    title: `Hack ${id}`,
    url: `https://hack-${id}.devpost.com/`,
    submission_period_dates: dates,
    prize_amount: prize,
    prizes_counts: { cash: 0, other },
    themes: [],
  });
  const body = (...hackathons: unknown[]) =>
    JSON.stringify({ hackathons, meta: { total_count: hackathons.length } });

  it('只办一天的、跨月的日期和别的币种', () => {
    const list = parseDevpostCompetitions(
      body(
        hackathon(1, 'Jun 05, 2027', '$CAD <span data-currency-value>1,050</span>'),
        hackathon(2, 'Oct 30 - Dec 04, 2026', '$<span data-currency-value>0</span>', 3),
        hackathon(3, 'Dec 01 - 07, 2026', '$<span data-currency-value>0</span>'),
      ),
      NOW,
    );
    expect(iso(list[0]!.startsAt)).toBe('2027-06-05T07:00:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2027-06-06T06:59:00.000Z');
    expect(list[0]).toMatchObject({ prize: 'CA$1,050', prizeUsd: 756 });
    expect(iso(list[1]!.startsAt)).toBe('2026-10-30T07:00:00.000Z');
    expect(iso(list[1]!.submissionDeadline)).toBe('2026-12-05T07:59:00.000Z');
    expect(list[1]).toMatchObject({ prize: '非现金奖品', prizeUsd: null });
    expect(list[2]).toMatchObject({ prize: null, prizeUsd: null });
  });

  it('日期读不懂时报结构变了', () => {
    expect(() => parseDevpostCompetitions(body(hackathon(1, '12/04/2026', '')), NOW)).toThrow(
      /Devpost 接口结构变了/,
    );
  });
});

describe('AI 比赛：Zindi', () => {
  it('奖金读出币种和数额，不收要邀请码的内部赛', () => {
    const list = parseZindiCompetitions(fixture('zindi'), NOW);
    expect(list.map((c) => c.externalId)).toEqual([
      'telcoretrieve-challenge-unlocking-telco-knowledge',
      'GenAI-for-Good-Challenge',
    ]);
    expect(list[0]).toMatchObject({
      name: 'TelcoRetrieve Challenge: Unlocking Telco Knowledge',
      organizer: 'ITU',
      url: 'https://zindi.world/competitions/telcoretrieve-challenge-unlocking-telco-knowledge',
      prize: '€25,000',
      prizeUsd: 27000,
    });
    expect(iso(list[0]!.registrationDeadline)).toBe('2027-01-06T23:59:00.000Z');
    expect(iso(list[0]!.submissionDeadline)).toBe('2027-01-13T22:55:00.000Z');
    expect(list[1]).toMatchObject({
      prize: '$40,000',
      prizeUsd: 40000,
      registrationDeadline: null,
    });
    expect(iso(list[1]!.submissionDeadline)).toBe('2026-12-13T04:59:00.000Z');
  });
});

describe('AI 比赛：EvalAI', () => {
  it('不收常驻的评测榜和关了报名的', () => {
    const list = parseEvalaiCompetitions(fixture('evalai'), NOW);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      externalId: '2742',
      name: '2026 Genomes to Fields (G2F) Maize Genotype x Environment Prediction Competition',
      kind: 'academic',
      organizer: 'G2F_GxE',
      url: 'https://eval.ai/web/challenges/challenge-page/2742/overview',
      topics: ['machine-learning', 'agriculture', 'data-science', 'yield'],
      prize: null,
      prizeUsd: null,
    });
    expect(iso(list[0]!.submissionDeadline)).toBe('2027-01-16T04:59:59.000Z');
  });
});

describe('AI 比赛：DataFountain', () => {
  it('已结束的和往届比赛的练习版都不收', () => {
    expect(parseDatafountainCompetitions(fixture('datafountain'), NOW)).toEqual([]);
  });

  it('进行中的照收', () => {
    // fixture 里没有进行中的比赛，把第一条改成比赛期间的样子
    const data = JSON.parse(fixture('datafountain'));
    data.cmpt.competitions[0].state = 'IN_SERVICE';
    const list = parseDatafountainCompetitions(
      JSON.stringify(data),
      new Date('2026-06-01T00:00:00Z'),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      externalId: '1169',
      name: 'AI新睿人才“星探计划”',
      organizer: '烟台睿创微纳技术股份有限公司',
      url: 'https://www.datafountain.cn/competitions/1169',
      topics: ['图像分割'],
      prize: '¥90,000',
      prizeUsd: 12500,
    });
    expect(iso(list[0]!.submissionDeadline)).toBe('2026-08-31T15:59:59.000Z');
  });
});

describe('AI 比赛：响应结构对不上', () => {
  it.each([
    ['Kaggle', parseKaggleCompetitions],
    ['天池', parseTianchiCompetitions],
    ['讯飞开放平台', parseXfyunCompetitions],
    ['Devpost', parseDevpostCompetitions],
    ['Zindi', parseZindiCompetitions],
    ['EvalAI', parseEvalaiCompetitions],
    ['DataFountain', parseDatafountainCompetitions],
  ])('%s 报结构变了', (label, parse) => {
    const error = (() => {
      try {
        parse('{"message":"blocked"}', NOW);
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(SourceFetchError);
    expect(error).toMatchObject({ kind: 'invalid' });
    expect((error as Error).message).toContain(`${label} 接口结构变了`);
  });
});

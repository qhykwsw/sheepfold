import { describe, expect, it } from 'vitest';
import {
  chunkByParagraph,
  parseAnalysis,
  parseBrief,
  parseJudgement,
  pickIndexes,
} from '../src/client';

describe('parseAnalysis', () => {
  it('容忍代码块包裹、越界分数与非法领域', () => {
    const analysis = parseAnalysis(
      '```json\n' +
        JSON.stringify({
          language: 'EN',
          title_zh: ' OpenAI 发布 GPT-6 ',
          summary_zh: '摘要',
          key_points: ['要点一', '', '要点二'],
          domains: ['AI', 'game', 'finance', 'ai'],
          importance: '120',
          importance_reason: '旗舰模型发布',
          games: [
            {
              name: ' Worst Class Ever ',
              name_zh: '我带过的最差一届',
              steam_appid: '5175310',
              main: true,
            },
            { name: 'worst class ever!', name_zh: null, steam_appid: null },
            { name_zh: '缺原名' },
            { name: 'Needle In A Haystack Simulator', steam_appid: 0, main: 'false' },
            { name: 'Slay the Spire', main: '顺带' },
          ],
        }) +
        '\n```',
      ['ai', 'game'],
    );
    expect(analysis).toEqual({
      language: 'en',
      titleZh: 'OpenAI 发布 GPT-6',
      summaryZh: '摘要',
      keyPoints: ['要点一', '要点二'],
      domains: ['ai', 'game'],
      importance: 100,
      importanceReason: '旗舰模型发布',
      games: [
        { name: 'Worst Class Ever', nameZh: '我带过的最差一届', steamAppId: 5175310, main: true },
        { name: 'Needle In A Haystack Simulator', nameZh: null, steamAppId: null, main: false },
        { name: 'Slay the Spire', nameZh: null, steamAppId: null, main: null },
      ],
    });
  });

  it('修复字符串里未转义的双引号（模型把“冰岛”写成了 "冰岛"）', () => {
    const analysis = parseAnalysis(
      '{"language":"zh","title_zh":"《欧洲卡车模拟2》"冰岛"DLC将于11月11日发售","summary_zh":"官方宣布"冰岛"DLC将于11月11日发售。","key_points":[],"domains":["game"],"importance":45,"importance_reason":"常规 DLC"}',
      ['ai', 'game'],
    );
    expect(analysis.titleZh).toBe('《欧洲卡车模拟2》"冰岛"DLC将于11月11日发售');
    expect(analysis.summaryZh).toBe('官方宣布"冰岛"DLC将于11月11日发售。');
  });
});

describe('chunkByParagraph', () => {
  it('按段落切块，单块不超过上限（单段超长时独占一块）', () => {
    const text = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(120), 'd'.repeat(10)].join('\n\n');
    expect(chunkByParagraph(text, 100).map((c) => c.length)).toEqual([82, 120, 10]);
  });
});

describe('parseJudgement / parseBrief', () => {
  it('候选编号从 1 开始，0 或越界视为没有匹配', () => {
    expect(parseJudgement('{"match": 2}', 3)).toBe(1);
    expect(parseJudgement('{"match": 0}', 3)).toBeNull();
    expect(parseJudgement('{"match": 4}', 3)).toBeNull();
  });

  it('简报按领域整理：只认本领域候选、去掉空点评、事件不跨领域重复，各自截到上限', () => {
    const sections = [
      { slug: 'ai', name: 'AI', limit: 2, candidates: [0, 1, 2] },
      { slug: 'game', name: '游戏', limit: 2, candidates: [2, 3] },
    ];
    const draft = parseBrief(
      JSON.stringify({
        intro: ' 导语 ',
        sections: [
          {
            domain: 'game',
            entries: [
              { id: 3, comment: '已在 AI 里' },
              { id: 1, comment: '不是游戏的候选' },
              { id: 4, comment: '游戏点评' },
            ],
          },
          {
            domain: 'ai',
            entries: [
              { id: 3, comment: '点评三' },
              { id: 1, comment: ' ' },
              { id: 2, comment: '点评二' },
              { id: 1, comment: '超出上限' },
            ],
          },
        ],
      }),
      sections,
    );
    expect(draft).toEqual({
      intro: '导语',
      entries: [
        { domain: 'ai', index: 2, comment: '点评三' },
        { domain: 'ai', index: 1, comment: '点评二' },
        { domain: 'game', index: 3, comment: '游戏点评' },
      ],
    });
  });
});

describe('pickIndexes', () => {
  it('编号从 1 开始，去重、去掉越界并截到上限', () => {
    expect(pickIndexes([2, 2, 0, 5, 1], 3)).toEqual([1, 0]);
    expect(pickIndexes([1, 2, 3], 3, 2)).toEqual([0, 1]);
  });
});

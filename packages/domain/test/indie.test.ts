import { describe, expect, it } from 'vitest';
import {
  bilibiliAmbiguityKey,
  bilibiliKeyword,
  createMajorStudioMatcher,
  decideGameKind,
  evaluateGame,
  GAME_PORTAL_NAMES,
  GAME_SIGNAL_THRESHOLDS,
  gameNameSegments,
  isNewRelease,
  releaseLabel,
  gameNameKey,
  gameSignalText,
  isNewlyListed,
  matchKnownGames,
  mediaOutlet,
  mentionVerdict,
  pickSteamCandidate,
  steamAppIdsIn,
  textMentions,
  titleNamesGame,
  type KnownGame,
} from '../src';

const now = new Date('2026-11-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const empty = { players: [], followers: [], bilibili: [], media: [] };
const T = GAME_SIGNAL_THRESHOLDS;

describe('evaluateGame', () => {
  it('任意一路达标就上榜，只看最近 30 天', () => {
    const result = evaluateGame(
      {
        ...empty,
        players: [
          { at: hoursAgo(1), value: T.players * 1.2 },
          { at: hoursAgo(24 * 31), value: T.players * 40 },
        ],
      },
      now,
      { countPlayers: true },
    );
    expect(result.listed).toBe(true);
    expect(result.signals.find((s) => s.signal === 'players')).toMatchObject({
      value: T.players * 1.2,
      qualified: true,
    });
  });

  it('关注数按窗口开始前最近一次采样算新增', () => {
    const result = evaluateGame(
      {
        ...empty,
        followers: [
          { at: hoursAgo(24 * 32), value: 0 },
          { at: hoursAgo(24 * 30.5), value: T.followers / 3 },
          { at: hoursAgo(24 * 3), value: T.followers },
          { at: hoursAgo(1), value: (T.followers * 4) / 3 },
        ],
      },
      now,
      { countPlayers: true },
    );
    expect(result.signals.find((s) => s.signal === 'followers')).toMatchObject({
      value: T.followers,
      qualified: true,
    });
  });

  it('媒体按不同媒体计数，三家门户合起来算一家；挂机类不看在线人数', () => {
    const observations = {
      ...empty,
      players: [{ at: hoursAgo(1), value: 50_000 }],
      media: [
        { outlet: mediaOutlet('GameLook'), at: hoursAgo(2) },
        { outlet: mediaOutlet('公众号：GameLook'), at: hoursAgo(3) },
        ...GAME_PORTAL_NAMES.map((name) => ({ outlet: mediaOutlet(name), at: hoursAgo(5) })),
      ],
    };
    const result = evaluateGame(observations, now, { countPlayers: false });
    expect(result.listed).toBe(false);
    expect(result.signals.map((s) => s.signal)).toEqual(['followers', 'bilibili', 'media']);
    expect(result.signals.find((s) => s.signal === 'media')?.value).toBe(2);
    const major = evaluateGame(observations, now, { countPlayers: false, kind: 'major' });
    expect(major.signals.find((s) => s.signal === 'media')?.value).toBe(4);
  });

  it('讨论度取倍数最高的一路，多一路达标加分，并随时间衰减', () => {
    const fresh = evaluateGame(
      {
        ...empty,
        players: [{ at: now, value: T.players * 2 }],
        bilibili: [{ at: now, value: T.bilibili }],
      },
      now,
      { countPlayers: true },
    );
    expect(fresh.buzz).toBeCloseTo(2.5);
    const old = evaluateGame(
      { ...empty, players: [{ at: hoursAgo(72), value: T.players * 2 }] },
      now,
      { countPlayers: true },
    );
    expect(old.buzz).toBeCloseTo(1);
  });

  it('大厂游戏只看在线和媒体两路，标准更高', () => {
    const result = evaluateGame(
      {
        ...empty,
        players: [{ at: hoursAgo(1), value: 20_000 }],
        followers: [
          { at: hoursAgo(24 * 31), value: 0 },
          { at: hoursAgo(1), value: 90_000 },
        ],
        bilibili: [{ at: hoursAgo(1), value: 9_000_000 }],
        media: Array.from({ length: 8 }, (_, i) => ({ outlet: `m${i}`, at: hoursAgo(2) })),
      },
      now,
      { countPlayers: true, kind: 'major' },
    );
    expect(result.signals.map((s) => [s.signal, s.qualified])).toEqual([
      ['players', false],
      ['media', true],
    ]);
    expect(result.listed).toBe(true);
  });
});

describe('媒体计数', () => {
  const game = (name: string, nameZh: string | null = null, aliases: string[] = []): KnownGame => ({
    name,
    nameZh,
    aliases,
  });
  const sts = game('Slay the Spire', '杀戮尖塔');

  it('同一家媒体的不同渠道算一家', () => {
    expect(mediaOutlet('公众号：GameLook')).toBe(mediaOutlet('GameLook'));
    expect(mediaOutlet('Bluesky：IGN')).toBe(mediaOutlet('IGN'));
    expect(mediaOutlet('游戏葡萄')).not.toBe(mediaOutlet('游戏陀螺'));
  });

  it('标题里的名字后面紧跟续作编号或副标题的，不算点名老游戏', () => {
    expect(titleNamesGame('《杀戮尖塔2》为什么口碑与热度反差这么大？', sts)).toBe(false);
    expect(titleNamesGame('Slay the Spire 2 early access review', sts)).toBe(false);
    expect(titleNamesGame('Hades II is out now', game('Hades'))).toBe(false);
    expect(titleNamesGame('《空洞骑士：丝之歌》DLC官宣', game('Hollow Knight', '空洞骑士'))).toBe(
      false,
    );
    expect(titleNamesGame('国产《艾希》续作众筹结束！', game('ICEY', '艾希'))).toBe(false);
    expect(
      titleNamesGame(
        '《杀戮尖塔2》为什么口碑与热度反差这么大？',
        game('Slay the Spire 2', '杀戮尖塔2'),
      ),
    ).toBe(true);
    expect(titleNamesGame('国产《艾希》续作众筹结束！', game('ICEY 2', null, ['艾希：续']))).toBe(
      true,
    );
    expect(titleNamesGame('迟到的正义：锐评《杀戮尖塔》1.1.3版本', sts)).toBe(true);
    expect(titleNamesGame('Hades 2 million copies sold', game('Hades'))).toBe(true);
    expect(titleNamesGame('杀戮尖塔二为什么这么反差？', sts)).toBe(false);
    expect(titleNamesGame('《杀戮尖塔》二周年', sts)).toBe(true);
    const trails = game('The Legend of Heroes: Trails beyond the Horizon', null, [
      '英雄传说 界之轨迹',
    ]);
    expect(titleNamesGame('《英雄传说 界之轨迹》完结篇明年推出', trails)).toBe(false);
    expect(titleNamesGame('《英雄传说 界之轨迹》上线', trails)).toBe(true);
    const horizon = game('The Legend of Heroes: Trails beyond the Horizon', null, [
      '英雄传说：地平线之外',
    ]);
    expect(
      titleNamesGame(
        'The Legend of Heroes: Trails beyond the Horizon sequel to launch by 2027',
        horizon,
      ),
    ).toBe(false);
    expect(titleNamesGame('Falcom确认《英雄传说 界之轨迹》续作', horizon)).toBe(false);
    expect(titleNamesGame('The Legend of Heroes: Trails beyond the Horizon review', horizon)).toBe(
      true,
    );
  });

  it('书名号里中文名前后还挨着字的，是另一款', () => {
    const dr2 = game('Danganronpa 2: Goodbye Despair', '超级弹丸论破2');
    expect(titleNamesGame('《超级弹丸论破2×2》公开学级裁判系统', dr2)).toBe(false);
    expect(titleNamesGame('《超级弹丸论破2》上架', dr2)).toBe(true);
    expect(titleNamesGame('《新杀戮尖塔》公布', sts)).toBe(false);
    expect(titleNamesGame('《明末渊虚之羽》销量破百万', game('Wuchang', '明末：渊虚之羽'))).toBe(
      true,
    );
  });

  it('两个字的中文名要用书名号括起来才算，空格和标点不影响', () => {
    const jiaohun = game('JIAOHUN', '叫魂');
    expect(gameNameSegments('叫魂')).toEqual(['叫魂']);
    expect(titleNamesGame('国产恐怖新游《叫魂》全新实机', jiaohun)).toBe(true);
    expect(titleNamesGame('这声音像在叫魂', jiaohun)).toBe(false);
    expect(
      titleNamesGame('类魂游戏《堕落之主 2》4 月发售', game('Lords of the Fallen II', '堕落之主2')),
    ).toBe(true);
    expect(
      titleNamesGame('《巴士模拟器27》上线电动巴士包', game('Bus Simulator 27', '巴士模拟器 27')),
    ).toBe(true);
    expect(
      titleNamesGame(
        'Muv Luv 少女庭园 Steam 全球上线',
        game('Muv-Luv Girls Garden', 'Muv-Luv 少女庭园'),
      ),
    ).toBe(true);
  });

  it('被同一条目里另一款游戏更长的名字盖住的不算', () => {
    const hk = game('Hollow Knight');
    expect(titleNamesGame('Hollow Knight Silksong review', hk)).toBe(true);
    expect(
      titleNamesGame('Hollow Knight Silksong review', hk, [game('Hollow Knight Silksong')]),
    ).toBe(false);
  });

  it('模型标了顺带提到的不算，标题点名的（只关联这一款或点名的不超过三款）直接算，其余复核', () => {
    const v = (
      titleNamed: boolean,
      titleNamedGames: number,
      linkedGames: number,
      main: boolean | null,
    ) => mentionVerdict({ titleNamed, titleNamedGames, linkedGames, main });
    expect(v(true, 1, 1, null)).toBe('counted');
    expect(v(true, 2, 2, true)).toBe('counted');
    expect(v(true, 1, 5, null)).toBe('counted');
    expect(v(true, 4, 6, true)).toBe('confirm');
    expect(v(false, 0, 1, true)).toBe('confirm');
    expect(v(false, 0, 1, null)).toBe('confirm');
    expect(v(true, 1, 3, false)).toBe('not_counted');
    expect(v(true, 1, 1, false)).toBe('not_counted');
  });

  it('文本匹配不分全半角、忽略标点和空格', () => {
    expect(textMentions('【黄金矿工：派对狂欢】好玩', '黄金矿工 派对狂欢')).toBe(true);
    expect(textMentions('trust me', 'Rust')).toBe(false);
  });
});

describe('对商店页', () => {
  const candidate = (
    appId: number,
    over: Partial<Parameters<typeof pickSteamCandidate>[0][number]> = {},
  ) => ({
    appId,
    name: 'PEAK',
    developers: [],
    publishers: [],
    releasedOn: null,
    reviewCount: 0,
    ...over,
  });
  const context = { reportText: '', reportedAt: new Date('2026-06-20T00:00:00Z') };

  it('先看开发商、发行商有没有在报道里出现', () => {
    const result = pickSteamCandidate(
      [
        candidate(1, { developers: ['Aggro Crab'], reviewCount: 1 }),
        candidate(2, { reviewCount: 900 }),
      ],
      { ...context, reportText: '《PEAK》由 Aggro Crab 和 Landfall 联合开发' },
    );
    expect(result).toEqual({ picked: expect.objectContaining({ appId: 1 }) });
  });

  it('再看发售日离报道最近的，最后看评测数，还分不出来交给模型', () => {
    expect(
      pickSteamCandidate(
        [
          candidate(1, { releasedOn: '2026-06-16', reviewCount: 10 }),
          candidate(2, { releasedOn: '2024-01-01', reviewCount: 900 }),
        ],
        context,
      ),
    ).toEqual({ picked: expect.objectContaining({ appId: 1 }) });
    expect(
      pickSteamCandidate(
        [candidate(1, { reviewCount: 5 }), candidate(2, { reviewCount: 50 })],
        context,
      ),
    ).toEqual({ picked: expect.objectContaining({ appId: 2 }) });
    expect(pickSteamCandidate([candidate(1), candidate(2)], context)).toEqual({
      tied: [expect.objectContaining({ appId: 1 }), expect.objectContaining({ appId: 2 })],
    });
  });
});

describe('分类', () => {
  const studios = createMajorStudioMatcher({
    studios: [
      {
        slug: 'tencent',
        name: '腾讯',
        names: ['Tencent', 'Level Infinite'],
        fiscalYear: '2025',
        revenue: '7517.66 亿元人民币',
        revenueUsd: 105,
        source: 'https://example.com/tencent',
        subsidiaries: [
          { name: 'Funcom', names: [], stake: '全资', source: 'https://example.com/funcom' },
        ],
      },
    ],
  });

  it('开发商或发行商任何一方在大厂名单里就是大厂游戏', () => {
    expect(
      decideGameKind(
        { steam: { developers: ['Funcom Oslo AS'], publishers: ['Self'] }, judged: null },
        studios,
      ),
    ).toEqual({ kind: 'major', majorStudio: 'tencent', reason: '开发商属于腾讯', idle: undefined });
    expect(
      decideGameKind(
        { steam: { developers: ['Funcore Games'], publishers: ['2P Games'] }, judged: null },
        studios,
      ),
    ).toMatchObject({ kind: 'indie', majorStudio: null });
  });

  it('没有商店页的按模型从报道里读出的开发商、发行商查名单；DLC 两边都不收', () => {
    const judged = (over: object) => ({
      type: 'game' as const,
      developers: [],
      publishers: [],
      idle: false,
      reason: '理由',
      released: null,
      ...over,
    });
    expect(
      decideGameKind({ steam: null, judged: judged({ publishers: ['Level Infinite'] }) }, studios),
    ).toMatchObject({ kind: 'major', reason: '发行商属于腾讯', publishers: ['Level Infinite'] });
    expect(
      decideGameKind(
        { steam: null, judged: judged({ type: 'dlc', reason: '丝之歌的 DLC' }) },
        studios,
      ),
    ).toMatchObject({ kind: 'other', reason: 'DLC：丝之歌的 DLC' });
    expect(decideGameKind({ steam: null, judged: judged({}) }, studios)).toMatchObject({
      kind: 'indie',
      reason: '报道里看不出开发商、发行商，按独立游戏算',
    });
    expect(
      decideGameKind({ steam: null, judged: judged({ released: '2012' }) }, studios),
    ).toMatchObject({ kind: 'indie', released: '2012' });
  });

  it('Steam 上带软件标签的不算游戏', () => {
    expect(
      decideGameKind(
        {
          steam: { developers: ['OBS'], publishers: ['OBS'], genres: ['Utilities', 'Indie'] },
          judged: null,
        },
        studios,
      ),
    ).toMatchObject({ kind: 'other', reason: '不是游戏（Steam 标签是软件：Utilities）' });
  });
});

describe('游戏名', () => {
  it('匹配键忽略大小写、全半角、商标符号、书名号和标点', () => {
    expect(gameNameKey('《Worst Class Ever™》')).toBe(gameNameKey('worst class ever!'));
    expect(gameNameKey('我带过的最差一届')).toBe('我带过的最差一届');
  });

  it('正文里提到的已知游戏作为标准名，短名字不算', () => {
    const known = [
      { name: 'Worst Class Ever', nameZh: '我带过的最差一届', aliases: [] },
      { name: 'Rat', nameZh: '老鼠', aliases: [] },
    ];
    expect(matchKnownGames(known, 'The worst class ever demo is a Rat race')).toEqual([known[0]]);
  });

  it('简称按名字的片段认出来，英文名要整词匹配', () => {
    const pawnshop = {
      name: 'Probably Stolen - Cyberpunk Shopkeeper Sim',
      nameZh: '深空当铺：可能是偷的',
      aliases: [],
    };
    const rust = { name: 'Rust', nameZh: null, aliases: [] };
    expect(gameNameSegments(pawnshop.nameZh)).toEqual([
      '深空当铺：可能是偷的',
      '深空当铺',
      '可能是偷的',
    ]);
    expect(matchKnownGames([pawnshop, rust], '王老菊教你童叟无欺，游戏：《深空当铺》')).toEqual([
      pawnshop,
    ]);
    expect(matchKnownGames([rust], 'trust me, rustic')).toEqual([]);
    expect(matchKnownGames([rust], '《Rust》更新了新地图')).toEqual([rust]);
  });

  it('B 站关键词太短或太泛时用中文全名或"名字 游戏"', () => {
    const game = (name: string, nameZh: string | null, aliases: string[] = []) => ({
      name,
      nameZh,
      aliases,
    });
    expect(bilibiliKeyword(game('HUNGER', null, ['饥饿']))).toBe('饥饿 游戏');
    expect(bilibiliKeyword(game('ARK: Survival Ascended', '方舟: 生存飞升'))).toBe('方舟 生存飞升');
    const goldMiner = game('Gold Miner: Party Rush', '黄金矿工:派对狂欢');
    expect(bilibiliAmbiguityKey(goldMiner)).toBe('黄金矿工');
    expect(bilibiliKeyword(goldMiner, new Set(['黄金矿工']))).toBe('黄金矿工 派对狂欢');
    expect(bilibiliKeyword(game('Subnautica', '深海迷航'), new Set(['深海迷航']))).toBe(
      '深海迷航 游戏',
    );
    expect(bilibiliKeyword(game('PEAK', null), new Set(['peak']))).toBe('PEAK 游戏');
    expect(bilibiliKeyword(game('Ena', null))).toBe('Ena 游戏');
  });

  it('B 站搜索关键词取中文名里第一段有汉字的', () => {
    const game = (name: string, nameZh: string | null, aliases: string[] = []) => ({
      name,
      nameZh,
      aliases,
    });
    expect(bilibiliKeyword(game('Probably Stolen', '深空当铺：可能是偷的'))).toBe('深空当铺');
    expect(bilibiliKeyword(game('Valheim', 'Valheim: 英灵神殿'))).toBe('英灵神殿');
    expect(bilibiliKeyword(game('Killing Floor 3', null, ['杀戮空间3']))).toBe('杀戮空间3');
    expect(bilibiliKeyword(game('ROB RUN', null))).toBe('ROB RUN');
  });

  it('取出正文里的 Steam appid', () => {
    expect(
      steamAppIdsIn(
        'see https://store.steampowered.com/app/5175310/x and store.steampowered.com/app/42 and https://store.steampowered.com/news/app/4348910/view/1',
      ),
    ).toEqual(new Set([5175310, 42, 4348910]));
  });

  it('展示文案', () => {
    expect(gameSignalText('players', 32_000)).toBe('Steam 在线 3.2 万');
    expect(gameSignalText('followers', 1200)).toBe('关注 +1,200');
    expect(gameSignalText('media', 5)).toBe('5 家媒体');
    expect(gameSignalText('bilibili', 2_100_000)).toBe('B 站播放 210 万');
  });
});

describe('isNewlyListed', () => {
  it('首次上榜 7 天内算新上榜', () => {
    const at = new Date('2026-11-20T12:00:00+08:00');
    expect(isNewlyListed(new Date('2026-11-18T12:00:00+08:00'), at)).toBe(true);
    expect(isNewlyListed(new Date('2026-11-12T12:00:00+08:00'), at)).toBe(false);
    expect(isNewlyListed(null, at)).toBe(false);
  });
});

describe('新作与发售日期', () => {
  const at = new Date('2026-11-10T12:00:00+08:00');
  const createdAt = new Date('2026-11-01T00:00:00Z');
  const released = (releasedOn: string | null, releaseDate: string | null = null) => ({
    status: 'released',
    releasedOn,
    releaseDate,
    createdAt,
  });
  const unlisted = (firstReported: string) => ({
    status: 'unlisted',
    releasedOn: null,
    releaseDate: null,
    createdAt: new Date(firstReported),
  });

  it('未发售的都算新作，已发售的看窗口，发售日解析不了的当作发售已久', () => {
    expect(
      isNewRelease({ status: 'demo', releasedOn: null, releaseDate: 'Q1 2027', createdAt }, 30, at),
    ).toBe(true);
    expect(isNewRelease(released('2026-08-13'), 90, at)).toBe(true);
    expect(isNewRelease(released('2026-08-11'), 90, at)).toBe(false);
    expect(isNewRelease(released(null, '2016年2月26日'), 365, at)).toBe(false);
    expect(isNewRelease(released('2016-02-26'), null, at)).toBe(true);
  });

  it('还没上 Steam 的按第一次被报道的日期算', () => {
    expect(isNewRelease(unlisted('2026-10-20T00:00:00Z'), 30, at)).toBe(true);
    expect(isNewRelease(unlisted('2026-05-01T00:00:00Z'), 90, at)).toBe(false);
    expect(isNewRelease(unlisted('2026-05-01T00:00:00Z'), null, at)).toBe(true);
  });

  it('还没上 Steam、知道首次发售时间的按它算，只写到年月的按最后一天', () => {
    const old = { ...unlisted('2026-11-01T00:00:00Z'), releaseDate: '2012' };
    expect(isNewRelease(old, 90, at)).toBe(false);
    expect(isNewRelease({ ...old, releaseDate: '2026-08' }, 90, at)).toBe(true);
    expect(isNewRelease({ ...old, releaseDate: '2026-07' }, 90, at)).toBe(false);
  });

  it('发售日期文案：今年的不带年份，模糊时间照 Steam 写', () => {
    expect(releaseLabel(released('2026-11-10'), at)).toBe('11 月 10 日发售');
    expect(releaseLabel(released('2016-02-26'), at)).toBe('2016 年 2 月 26 日发售');
    expect(
      releaseLabel(
        { status: 'upcoming', releasedOn: '2026-11-20', releaseDate: 'Nov 20, 2026' },
        at,
      ),
    ).toBe('预计 11 月 20 日发售');
    const upcoming = (releaseDate: string) =>
      releaseLabel({ status: 'upcoming', releasedOn: null, releaseDate }, at);
    expect(upcoming('Q1 2027')).toBe('预计 2027 年第一季度');
    expect(upcoming('December 2026')).toBe('预计 2026 年 12 月');
    expect(upcoming('2027')).toBe('预计 2027 年');
    expect(upcoming('Coming soon')).toBe('即将推出');
    expect(upcoming('To be announced')).toBe('发售时间待定');
    expect(
      releaseLabel({ status: 'unlisted', releasedOn: null, releaseDate: null }, at),
    ).toBeNull();
  });
});

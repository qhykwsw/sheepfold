import { z } from 'zod';
import { compactNumber } from './format';
import { mediaOutlet } from './game-names';
import { majorStudioReason, type MajorStudioMatcher } from './major-studios';

export const GAME_SIGNALS = ['players', 'followers', 'bilibili', 'media'] as const;
export type GameSignal = (typeof GAME_SIGNALS)[number];

export const GAME_SIGNAL_LABELS: Record<GameSignal, string> = {
  players: 'Steam 在线',
  followers: 'Steam 关注',
  bilibili: 'B 站',
  media: '媒体报道',
};

export const GAME_SIGNAL_THRESHOLDS: Record<GameSignal, number> = {
  players: 5000,
  followers: 6000,
  bilibili: 2_000_000,
  media: 4,
};

// 几乎每款游戏都报的三家综合门户，独立游戏的媒体报道里合起来只算一家
export const GAME_PORTAL_NAMES = ['3DM', '游侠网', '游民星空'] as const;
const GAME_PORTAL_OUTLETS: ReadonlySet<string> = new Set(GAME_PORTAL_NAMES.map(mediaOutlet));
const PORTAL_OUTLET = 'portal';

export const MAJOR_GAME_SIGNAL_THRESHOLDS = {
  players: 30_000,
  media: 8,
} as const satisfies Partial<Record<GameSignal, number>>;

export type ColumnGameKind = 'indie' | 'major';

export function gameSignalThresholds(kind: ColumnGameKind): Partial<Record<GameSignal, number>> {
  return kind === 'major' ? MAJOR_GAME_SIGNAL_THRESHOLDS : GAME_SIGNAL_THRESHOLDS;
}

// B 站搜索只能按全部时间的播放量取前 20 条，窗口短了过了发售高峰的游戏会记成 0
export const GAME_WINDOW_DAYS = 30;
export const GAME_NEW_DAYS = 7;
export function isNewlyListed(firstListedAt: Date | null, now: Date): boolean {
  return (
    firstListedAt !== null && now.getTime() - firstListedAt.getTime() < GAME_NEW_DAYS * 86_400_000
  );
}

export const GAME_RECENT_DAYS = 30;
const HALF_LIFE_HOURS = 72;
const EXTRA_SIGNAL_BONUS = 0.5;

export const GAME_STATUSES = ['released', 'demo', 'upcoming', 'unlisted'] as const;
export type GameStatus = (typeof GAME_STATUSES)[number];

export const GAME_STATUS_LABELS: Record<GameStatus, string> = {
  released: '已发售',
  demo: '有试玩',
  upcoming: '未发售',
  unlisted: '未上 Steam',
};

export const GAME_IMAGE_SOURCES = ['steam', 'taptap', 'rawg'] as const;
export type GameImageSource = (typeof GAME_IMAGE_SOURCES)[number];

export const GAME_KINDS = ['indie', 'major', 'other'] as const;
export type GameKind = (typeof GAME_KINDS)[number];

export const GAME_KIND_LABELS: Record<GameKind, string> = {
  indie: '独立游戏',
  major: '大厂游戏',
  other: '不收录',
};

export const GAME_METRICS = ['players', 'followers', 'bilibili'] as const;
export type GameMetric = (typeof GAME_METRICS)[number];

export const GameMention = z.object({
  name: z.string().min(1),
  nameZh: z.string().nullable(),
  steamAppId: z.number().int().positive().nullable(),
  main: z.boolean().nullable(),
});
export type GameMention = z.infer<typeof GameMention>;

export interface GameObservations {
  players: readonly { at: Date; value: number }[];
  followers: readonly { at: Date; value: number }[];
  bilibili: readonly { at: Date; value: number }[];
  media: readonly { outlet: string; at: Date }[];
}

export interface GameSignalResult {
  signal: GameSignal;
  value: number;
  multiple: number;
  qualified: boolean;
}

export interface GameEvaluation {
  listed: boolean;
  buzz: number;
  signals: GameSignalResult[];
}

const decay = (at: Date, now: Date) =>
  0.5 ** (Math.max(0, now.getTime() - at.getTime()) / 3_600_000 / HALF_LIFE_HOURS);

export function evaluateGame(
  observations: GameObservations,
  now: Date,
  options: { countPlayers: boolean; kind?: ColumnGameKind },
): GameEvaluation {
  const thresholds = gameSignalThresholds(options.kind ?? 'indie');
  const since = now.getTime() - GAME_WINDOW_DAYS * 86_400_000;
  const recent = <T extends { at: Date }>(rows: readonly T[]) =>
    rows.filter((row) => row.at.getTime() >= since && row.at.getTime() <= now.getTime());

  const results: GameSignalResult[] = [];
  const add = (signal: GameSignal, value: number, weighted: number) => {
    const threshold = thresholds[signal];
    if (threshold === undefined) return;
    results.push({
      signal,
      value,
      multiple: weighted / threshold,
      qualified: value >= threshold,
    });
  };

  if (options.countPlayers) {
    const players = recent(observations.players);
    add(
      'players',
      Math.max(0, ...players.map((p) => p.value)),
      Math.max(0, ...players.map((p) => p.value * decay(p.at, now))),
    );
  }

  const followers = [...observations.followers]
    .filter((f) => f.at.getTime() <= now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const latest = followers.at(-1);
  const baseline =
    followers.filter((f) => f.at.getTime() <= since).at(-1) ??
    followers.find((f) => f.at.getTime() >= since);
  const growth = latest && baseline ? Math.max(0, latest.value - baseline.value) : 0;
  add('followers', growth, growth);

  // B 站每次采样已经是窗口内的合计，取最近一次
  const plays = recent(observations.bilibili).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  add('bilibili', plays?.value ?? 0, plays ? plays.value * decay(plays.at, now) : 0);

  const mergePortals = (options.kind ?? 'indie') === 'indie';
  const latestByOutlet = new Map<string, Date>();
  for (const m of recent(observations.media)) {
    const outlet = mergePortals && GAME_PORTAL_OUTLETS.has(m.outlet) ? PORTAL_OUTLET : m.outlet;
    const seen = latestByOutlet.get(outlet);
    if (!seen || seen < m.at) latestByOutlet.set(outlet, m.at);
  }
  add(
    'media',
    latestByOutlet.size,
    [...latestByOutlet.values()].reduce((sum, at) => sum + decay(at, now), 0),
  );

  const qualified = results.filter((r) => r.qualified);
  const best = Math.max(0, ...results.map((r) => r.multiple));
  return {
    listed: qualified.length > 0,
    buzz: best + EXTRA_SIGNAL_BONUS * Math.max(0, qualified.length - 1),
    signals: results,
  };
}

export function gameSignalText(signal: GameSignal, value: number): string {
  switch (signal) {
    case 'players':
      return `Steam 在线 ${compactNumber(value)}`;
    case 'followers':
      return `关注 +${compactNumber(value)}`;
    case 'bilibili':
      return `B 站播放 ${compactNumber(value)}`;
    case 'media':
      return `${value} 家媒体`;
  }
}

export const GAME_TYPES = ['game', 'dlc', 'mini', 'arcade', 'not_game'] as const;
export type GameType = (typeof GAME_TYPES)[number];

export const GAME_TYPE_LABELS: Record<GameType, string> = {
  game: '游戏',
  dlc: 'DLC',
  mini: '小游戏',
  arcade: '街机游戏',
  not_game: '不是游戏',
};

export interface GameJudgement {
  type: GameType;
  developers: string[];
  publishers: string[];
  idle: boolean;
  reason: string;
  released: string | null;
}

export const STEAM_SOFTWARE_GENRES: ReadonlySet<string> = new Set([
  'Accounting',
  'Animation & Modeling',
  'Audio Production',
  'Design & Illustration',
  'Education',
  'Game Development',
  'Photo Editing',
  'Software Training',
  'Utilities',
  'Video Production',
  'Web Publishing',
]);

export const NOT_A_GAME_PREFIX = '不是游戏';
export const steamTypeReason = (type: string) => `${NOT_A_GAME_PREFIX}（Steam 类型 ${type}）`;

export interface GameKindDecision {
  kind: GameKind;
  majorStudio: string | null;
  reason: string;
  idle?: boolean | undefined;
  developers?: string[] | undefined;
  publishers?: string[] | undefined;
  released?: string | null | undefined;
}

export function decideGameKind(
  input: {
    steam: {
      developers: readonly string[];
      publishers: readonly string[];
      genres?: readonly string[] | undefined;
    } | null;
    judged: GameJudgement | null;
  },
  studios: MajorStudioMatcher,
): GameKindDecision {
  const { steam, judged } = input;
  const idle = judged?.idle;
  const software = (steam?.genres ?? []).filter((genre) => STEAM_SOFTWARE_GENRES.has(genre));
  if (software.length > 0) {
    return {
      kind: 'other',
      majorStudio: null,
      reason: `${NOT_A_GAME_PREFIX}（Steam 标签是软件：${software.join('、')}）`,
      idle,
    };
  }
  if (!steam && judged && judged.type !== 'game') {
    return {
      kind: 'other',
      majorStudio: null,
      reason: `${GAME_TYPE_LABELS[judged.type]}：${judged.reason}`,
      idle,
    };
  }
  const fromSteam = steam && steam.developers.length + steam.publishers.length > 0;
  const credits = fromSteam ? steam : judged;
  const hit = credits ? studios.find(credits.developers, credits.publishers) : null;
  const read = {
    ...(!fromSteam && judged && judged.developers.length + judged.publishers.length > 0
      ? { developers: judged.developers, publishers: judged.publishers }
      : {}),
    ...(!steam && judged?.released ? { released: judged.released } : {}),
  };
  if (hit)
    return { kind: 'major', majorStudio: hit.slug, reason: majorStudioReason(hit), idle, ...read };
  return {
    kind: 'indie',
    majorStudio: null,
    reason: fromSteam
      ? '开发商、发行商都不在大厂名单里'
      : 'developers' in read
        ? '报道里的开发商、发行商都不在大厂名单里'
        : '报道里看不出开发商、发行商，按独立游戏算',
    idle,
    ...read,
  };
}

const PLATFORM_PREFIX =
  /^\s*(?:微信公众号|公众号|bluesky|youtube|x|twitter|b\s*站|bilibili|微博|知乎|小红书|抖音)\s*[：:]\s*/i;

export function mediaOutlet(sourceName: string): string {
  return gameNameKey(sourceName.replace(PLATFORM_PREFIX, '')) || sourceName;
}

export function gameNameKey(name: string): string {
  // 先去商标符号：NFKC 会把 ™ 变成 TM
  return name
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '');
}

export function gameNameKeys(...names: readonly (string | null | undefined)[]): string[] {
  return [...new Set(names.flatMap((name) => (name ? [gameNameKey(name)] : [])))].filter(Boolean);
}

export interface KnownGame {
  name: string;
  nameZh: string | null;
  aliases: readonly string[];
}

const hasCjk = (text: string) => /\p{Script=Han}/u.test(text);
const NAME_SEPARATORS = /\s*[：:|/（）()【】]\s*|\s+[-–—]\s+/;
const BOOK_MARKS = /[《》「」『』]/g;

// 太短的容易误匹配；整个名字放宽到 2 个字，叫魂、定海这样的两字名要留着
export function gameNameSegments(name: string): string[] {
  const whole = name.replace(BOOK_MARKS, '').trim();
  const long = (part: string, cjkMin: number) =>
    hasCjk(part) ? [...part].length >= cjkMin : part.replace(/\W/g, '').length >= 4;
  return [
    ...new Set([
      ...(long(whole, 2) ? [whole] : []),
      ...whole
        .split(NAME_SEPARATORS)
        .map((part) => part.trim())
        .filter((part) => part !== whole && long(part, 3)),
    ]),
  ];
}

interface CompactText {
  norm: string;
  text: string;
  at: number[];
}

const SKIPPED = /[\p{P}\p{S}\s]/u;

function compactText(raw: string): CompactText {
  const norm = raw.replace(/[™®©]/g, '').normalize('NFKC').toLowerCase();
  let text = '';
  const at: number[] = [];
  for (let i = 0; i < norm.length;) {
    const char = String.fromCodePoint(norm.codePointAt(i)!);
    if (!SKIPPED.test(char)) {
      text += char;
      for (let k = 0; k < char.length; k += 1) at.push(i);
    }
    i += char.length;
  }
  return { norm, text, at };
}

const OPENING = '《「『“"\'(（[【';
const CLOSING = '》」』”"\')）]】';
// 挨着汉字不算断词失败，如"Hades新作"
const isWordChar = (char: string | undefined) => !!char && /[\p{Script=Latin}\p{N}]/u.test(char);
const SEQUEL_NUMBER =
  /^\s*(?:\d{1,2}(?![\d.,%万千百亿年月日号周天时人款个位名元折分倍]|\s*(?:million|thousand|k\b|%|years?|days?|hours?|percent))|(?:ii|iii|iv|vi|vii|viii|ix)(?![\p{L}\p{N}])|[ⅱ-ⅻ](?![\p{L}\p{N}])|[二三四五六七八九](?![十百千万亿周年月日号测期季次代部章级档人款个位名元折分倍]))/u;
const SEQUEL_WORD = /^\s*(?:续作|续篇|续集|新作|完结篇|sequel\b)/u;
// 书名号里挨着字母、汉字或"×"的是另一款，如"《超级弹丸论破2×2》"里的"超级弹丸论破2"
const isTitleChar = (char: string | undefined) => !!char && /[\p{L}×]/u.test(char);

interface Occurrence {
  start: number;
  end: number;
  sequel: boolean;
}

function occurrencesOf(text: CompactText, name: string): Occurrence[] {
  const key = gameNameKey(name);
  if (!key) return [];
  const cjk = hasCjk(key);
  const found: Occurrence[] = [];
  for (let index = text.text.indexOf(key); index >= 0; index = text.text.indexOf(key, index + 1)) {
    const start = text.at[index]!;
    const lastAt = text.at[index + key.length - 1]!;
    const end = lastAt + String.fromCodePoint(text.norm.codePointAt(lastAt)!).length;
    const before = text.norm[start - 1];
    const after = text.norm[end];
    // 英文名要整词匹配，免得 Rust 匹配到 trust
    if (!cjk && (isWordChar(before) || isWordChar(after))) continue;
    // 两个字的中文名太容易撞上普通词，要用书名号、引号括起来才算
    if (cjk && [...key].length <= 2 && !(before && OPENING.includes(before))) continue;
    if (cjk && [...key].length <= 2 && !(after && CLOSING.includes(after))) continue;
    if (
      cjk &&
      insideBookTitle(text.norm, start, end) &&
      (isTitleChar(before) || isTitleChar(after))
    )
      continue;
    found.push({ start, end, sequel: isSequel(text.norm, start, end) });
  }
  return found;
}

function insideBookTitle(norm: string, start: number, end: number): boolean {
  const before = norm.slice(0, start);
  if (before.lastIndexOf('《') <= before.lastIndexOf('》')) return false;
  const close = norm.indexOf('》', end);
  const reopen = norm.indexOf('《', end);
  return close >= 0 && (reopen < 0 || close < reopen);
}

// 书名号外的冒号多半是标题的话头，不算副标题
function isSequel(norm: string, start: number, end: number): boolean {
  const rest = norm.slice(end);
  const first = rest[0];
  if (first && CLOSING.includes(first)) return SEQUEL_WORD.test(rest.slice(1));
  if (SEQUEL_NUMBER.test(rest) || SEQUEL_WORD.test(rest)) return true;
  if (/^\s*[:：\-–—·~～]\s*[\p{L}\p{N}]|^\s+\p{L}/u.test(rest))
    return insideBookTitle(norm, start, end);
  return false;
}

const gameNames = (game: KnownGame) =>
  [game.name, game.nameZh, ...game.aliases].flatMap((name) => (name ? gameNameSegments(name) : []));

const contains = (outer: Occurrence, inner: Occurrence) =>
  outer.start <= inner.start &&
  outer.end >= inner.end &&
  outer.end - outer.start > inner.end - inner.start;

function gameOccurrences(text: CompactText, game: KnownGame): Occurrence[] {
  const all = gameNames(game).flatMap((name) => occurrencesOf(text, name));
  return all
    .filter((o) => !o.sequel && !all.some((c) => contains(c, o)))
    .sort((a, b) => b.end - b.start - (a.end - a.start));
}

export function titleNamesGame(
  title: string,
  game: KnownGame,
  others: readonly KnownGame[] = [],
): boolean {
  const text = compactText(title);
  const covering = others.flatMap((other) => gameOccurrences(text, other));
  return gameOccurrences(text, game).some((o) => !covering.some((c) => contains(c, o)));
}

export function textMentions(text: string, name: string): boolean {
  return occurrencesOf(compactText(text), name).length > 0;
}

export const TITLE_NAMED_MAX = 3;

// 人工标注里，标题点了名、模型标了顺带的全是顺带
export function mentionVerdict(input: {
  titleNamed: boolean;
  titleNamedGames: number;
  linkedGames: number;
  main: boolean | null;
}): 'counted' | 'not_counted' | 'confirm' {
  if (input.main === false) return 'not_counted';
  if (input.titleNamed && (input.linkedGames === 1 || input.titleNamedGames <= TITLE_NAMED_MAX))
    return 'counted';
  return 'confirm';
}

interface KeywordParts {
  chinese: string | undefined;
  main: string;
  subtitled: boolean;
  full: string;
}

const hanCount = (part: string) => [...part].filter((c) => hasCjk(c)).length;

function keywordParts(game: KnownGame): KeywordParts {
  const chinese = [game.nameZh, ...game.aliases]
    .find((name) => name && hasCjk(name))
    ?.replace(BOOK_MARKS, '')
    .trim();
  if (!chinese)
    return { chinese, main: game.name.trim(), subtitled: false, full: game.name.trim() };
  const parts = chinese
    .split(NAME_SEPARATORS)
    .map((part) => part.trim())
    .filter(Boolean);
  const chineseParts = parts.filter((part) => hasCjk(part));
  return {
    chinese,
    main: parts.find((part) => hanCount(part) >= 2) ?? chinese,
    subtitled: chineseParts.length > 1,
    full: chineseParts.join(' '),
  };
}

export function bilibiliAmbiguityKey(game: KnownGame): string {
  return gameNameKey(keywordParts(game).main);
}

export function bilibiliKeyword(
  game: KnownGame,
  ambiguousKeys: ReadonlySet<string> = new Set(),
): string {
  const { chinese, main, subtitled, full } = keywordParts(game);
  const ambiguous = ambiguousKeys.has(gameNameKey(main));
  if (!chinese) return gameNameKey(main).length < 4 || ambiguous ? `${main} 游戏` : main;
  if (hanCount(main) <= 2 || ambiguous) return subtitled ? full : `${main} 游戏`;
  return main;
}

export function matchKnownGames<T extends KnownGame>(
  known: readonly T[],
  text: string,
  limit = 20,
): T[] {
  const compact = compactText(text);
  return known
    .flatMap((game) => {
      const hit = gameOccurrences(compact, game)[0];
      return hit ? [{ game, length: hit.end - hit.start }] : [];
    })
    .sort((a, b) => b.length - a.length)
    .slice(0, limit)
    .map((m) => m.game);
}

export interface SteamCandidate {
  appId: number;
  name: string;
  developers: readonly string[];
  publishers: readonly string[];
  releasedOn: string | null;
  reviewCount: number;
}

export function pickSteamCandidate<T extends SteamCandidate>(
  candidates: readonly T[],
  context: { reportText: string; reportedAt: Date },
): { picked: T } | { tied: T[] } {
  if (candidates.length <= 1) return candidates[0] ? { picked: candidates[0] } : { tied: [] };
  const credited = candidates.filter((c) =>
    [...c.developers, ...c.publishers].some(
      (company) => company.trim().length >= 3 && textMentions(context.reportText, company),
    ),
  );
  let pool = credited.length > 0 ? credited : [...candidates];
  if (pool.length === 1) return { picked: pool[0]! };

  if (pool.every((c) => c.releasedOn)) {
    const distance = (c: T) =>
      Math.abs(new Date(`${c.releasedOn}T00:00:00+08:00`).getTime() - context.reportedAt.getTime());
    const nearest = Math.min(...pool.map(distance));
    pool = pool.filter((c) => distance(c) === nearest);
    if (pool.length === 1) return { picked: pool[0]! };
  }

  const most = Math.max(...pool.map((c) => c.reviewCount));
  const top = pool.filter((c) => c.reviewCount === most);
  return top.length === 1 ? { picked: top[0]! } : { tied: top };
}

export function steamAppIdsIn(text: string): Set<number> {
  return new Set(
    [
      ...text.matchAll(
        /(?:store\.steampowered\.com\/(?:app|news\/app|agecheck\/app)|steamcommunity\.com\/app)\/(\d+)/g,
      ),
    ].map((match) => Number(match[1])),
  );
}

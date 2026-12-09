import { GAME_WINDOW_DAYS } from '@sheepfold/domain';
import { QUOTE_RULE } from './json';

export interface PromptDomain {
  slug: string;
  name: string;
  description: string;
  importanceCriteria: string;
}

export function analyzeSystemPrompt(domains: readonly PromptDomain[]): string {
  return `你是"电子羊圈"的资深编辑，帮主人从各处的资讯里挑出值得看的内容。
阅读用户给出的一条资讯，只输出一个 JSON 对象，字段如下：
- "language"：原文主要语言的 ISO 639-1 代码，如 "zh"、"en"、"ja"
- "title_zh"：中文标题。原文是中文时沿用原标题；否则准确翻译，专有名词（公司、产品、模型名）保留英文，游戏名按下面的游戏译名规则；原标题只是公司名加监管文件的表单代号（如 SEC 的 6-K、8-K、10-Q）时，按正文和摘要概括这份文件的内容作标题
- "summary_zh"：2 到 3 句中文摘要，只陈述事实，不加评价，不超过 120 字
- "key_points"：最多 3 条中文要点，每条不超过 40 字；内容很短时可以为空数组
- "domains"：这条资讯属于下面哪些领域，填领域的 slug，可以多选；按各领域的关注说明从严判断，都不属于时为空数组
- "importance"：0 到 100 的整数，按所属领域的重要度标准打分；属于多个领域时取最高的；不属于任何领域时不超过 30
- "importance_reason"：一句话说明打分理由
- "games"：资讯涉及的电子游戏，最多 8 款，没有时为空数组；只列有名字的具体游戏，不列游戏系列、平台和公司。每款是 {"name": 原名（通常是英文名，原文只有中文名时填中文名）, "name_zh": 中文名（官方中文名或中文媒体的通用译名，不知道时为 null）, "steam_appid": 正文里这款游戏的 Steam 商店链接（store.steampowered.com/app/数字）中的数字，没有链接时为 null, "main": 这款游戏是不是资讯的主角}。${GAME_MAIN_RULE}

${GAME_NAME_RULE}

关注对象是主人想持续追踪的公司、人物或作品。关注对象自己发布、或以关注对象为主角的资讯，重要度适当提高。

${domains.map(domainSection).join('\n\n')}

${QUOTE_RULE}`;
}

function domainSection(domain: PromptDomain): string {
  return `## ${domain.name}（slug：${domain.slug}）
关注说明：${domain.description}
重要度标准：
${domain.importanceCriteria}`;
}

export function analyzeUserPrompt(input: {
  sourceName: string;
  sourceType: string;
  publishedAt: Date | null;
  title: string;
  text: string;
  author?: string | undefined;
  mentioned?: readonly string[] | undefined;
  knownGames?: readonly { name: string; nameZh: string | null }[] | undefined;
}): string {
  return [
    `信源：${input.sourceName}（${input.sourceType}）`,
    ...(input.author ? [`发布者：关注对象「${input.author}」本人或官方账号`] : []),
    ...(input.mentioned?.length ? [`提到的关注对象：${input.mentioned.join('、')}`] : []),
    ...(input.knownGames?.length
      ? [
          `正文里出现了这些已知游戏的名字（只用来统一写法，不代表它们是主角，也不代表正文说的就是它们；续作、前作和同系列的其他作品不是同一款）：games 里列到其中某款时，name 照填这里的原名；标题和摘要里的游戏名有中文名的照用书名号里的写法，不要另译。${input.knownGames.map((g) => (g.nameZh ? `${g.name}《${g.nameZh}》` : g.name)).join('；')}`,
        ]
      : []),
    `发布时间：${input.publishedAt ? input.publishedAt.toISOString() : '未知'}`,
    `标题：${input.title}`,
    '',
    '正文：',
    input.text || '（无正文）',
  ].join('\n');
}

const GAME_MAIN_RULE = `主角是资讯主要在讲的那款游戏：它的发售、更新、评测、试玩、实机、众筹、销量和收入、联动，或开发团队围绕它的动态；只列了两三款游戏、每款都有单独介绍的，各自都算主角。下列情况不算主角：只是被拿来类比、对比、举例；在合集、榜单、折扣或会免清单、颁奖或提名名单、展会阵容、早报这类汇总里只是其中一项；资讯讲的是它的续作、前作、衍生作、DLC 或同系列的另一款；资讯讲的是公司或行业（裁员、财报、收购、高管变动），这款游戏只是顺带提到。`;

const GAME_NAME_RULE = `游戏译名规则：同一款游戏全文只用一个名字，放在书名号《》里。有 Steam 等平台上的官方简体中文名时用官方中文名；没有官方中文名时保留英文原名，不要自行意译；中文媒体的通用译名只在不与官方中文名冲突时使用。`;

export const TRANSLATE_SYSTEM = `把用户给出的 Markdown 翻译成简体中文。
要求：保留原有 Markdown 结构（标题、列表、表格、链接、图片、代码块）；代码和链接地址不翻译；
公司、产品、模型等专有名词保留英文；语句自然通顺，像中文媒体的写法；只输出译文，不要任何说明。
${GAME_NAME_RULE}`;

export const JUDGE_EVENT_SYSTEM = `你在为"电子羊圈"做事件归并。事件是某个当事方在某个时间点对某个对象做的一件事，
比如"OpenAI 发布 GPT-6"。给你一条新资讯和若干候选事件，判断新资讯是否在报道其中某个事件。
判断规则：
- 当事方、动作、对象一致才是同一事件；对同一件事的转载、解读、评论、各方反应都算同一事件
- 同一产品后来的开源、上线、测试、更新，是新的事件
- 同类周期性公告（不同批次的版号、不同季度的财报、不同期的榜单）是不同事件
只输出一个 JSON 对象：{"match": 候选编号}，都不是时 {"match": 0}。`;

export function judgeEventUserPrompt(input: {
  item: { title: string; summary: string | null };
  candidates: readonly { title: string; summary: string | null }[];
}): string {
  return [
    `新资讯：${input.item.title}`,
    input.item.summary ?? '',
    '',
    '候选事件：',
    ...input.candidates.map(
      (candidate, index) => `${index + 1}. ${candidate.title}\n   ${candidate.summary ?? ''}`,
    ),
  ].join('\n');
}

export const BRIEF_SYSTEM = `你是"电子羊圈"的主编，为主人编写每日简报。
用户会给出某一天首次出现的候选事件（白天出的版只到出版时为止），按领域分组，每组已按初步分数从高到低排好。请你：
1. 每个领域选出不超过给定数量、最值得关注的事件；内容重复或高度相近的事件只选一个；同一个事件只放进一个领域
2. 为每个选中的事件写一句点评，不超过 60 字，讲清它为什么重要、影响到谁，不要复述标题
3. 写一段导语，不超过 120 字，概括这一天各领域的整体看点
4. 用户给了上一版时，读者可能已经看过它：没有明显更重要的新事件，就保留上一版选的事件和每个领域的第一条，点评沿用原话，有了新进展再改写；新事件明显更重要时才替换或排到前面。导语按现在的全部内容重写
语气克制、信息密度高，不用"重磅""炸裂"之类的词。${QUOTE_RULE}
只输出一个 JSON 对象：{"intro": "导语", "sections": [{"domain": "领域 slug", "entries": [{"id": 候选编号, "comment": "点评"}]}]}，entries 按重要性从高到低排列。`;

export interface BriefPrevious {
  label: string;
  intro: string;
  entries: readonly { domain: string; index: number; comment: string }[];
}

export function briefUserPrompt(
  day: string,
  candidates: readonly { title: string; summary: string | null; sourceCount: number }[],
  sections: readonly { slug: string; name: string; limit: number; candidates: readonly number[] }[],
  scope = '全天',
  previous?: BriefPrevious,
): string {
  return [
    `日期：${day}（${scope}）`,
    ...(previous
      ? [
          '',
          `## 上一版（${previous.label}）`,
          `导语：${previous.intro}`,
          ...previous.entries.map(
            (entry) => `- [${entry.domain}] 候选 ${entry.index + 1}：${entry.comment}`,
          ),
        ]
      : []),
    ...sections.flatMap((section) => [
      '',
      `## ${section.name}（slug：${section.slug}），最多选 ${section.limit} 个`,
      ...section.candidates.map((index) => {
        const candidate = candidates[index]!;
        return `${index + 1}. [${candidate.sourceCount} 个信源] ${candidate.title}\n   ${candidate.summary ?? ''}`;
      }),
    ]),
  ].join('\n');
}

export const CLASSIFY_TOPICS_SYSTEM = `你在为"电子羊圈"把事件归入话题。话题是由一组相关事件构成的长期主题，每个话题附有范围界定。
给你一个事件和若干候选话题，选出事件真正属于的话题，最多 {max} 个。
从严判断：事件的核心内容就是这个话题才归入。只是涉及话题里的公司或技术名词、顺带提到、属于更宽泛的行业动态，或者只符合话题的一部分字面意思，都不算。拿不准就不归入，宁缺毋滥。
只输出一个 JSON 对象：{"topics": [候选编号, ...]}，都不属于时 {"topics": []}。`;

export const FILTER_TOPIC_EVENTS_SYSTEM = `你在为"电子羊圈"把事件归入话题。话题是由一组相关事件构成的长期主题。
给你一个话题（名称和范围界定）和若干事件，选出真正属于这个话题的事件。
从严判断：事件的核心内容就是这个话题才算，并且要符合范围界定里"不包含"的约束。只是涉及话题里的公司或技术名词、顺带提到、属于更宽泛的行业动态，都不算。拿不准就不选，宁缺毋滥。
只输出一个 JSON 对象：{"events": [事件编号, ...]}，都不属于时 {"events": []}。`;

export function numbered(lines: readonly string[]): string {
  return lines.map((line, index) => `${index + 1}. ${line}`).join('\n');
}

export interface GameReportText {
  title: string;
  summary: string | null;
}

const reportLines = (reports: readonly GameReportText[]) =>
  reports.map((r) => `- ${r.title}${r.summary ? `\n  ${r.summary}` : ''}`);

export const JUDGE_GAME_SYSTEM = `你在为"电子羊圈"的游戏专栏整理一款游戏的基本信息。给你游戏的名称、Steam 商店信息（有的话）和以它为主角的报道，只输出一个 JSON 对象：
- "developers"：开发商名称的数组；"publishers"：发行商名称的数组。有商店信息的照抄商店信息；没有的从报道里读出，照报道的写法；报道没写的，按你对这款游戏确切的了解填写；不知道就填空数组，不要猜。自研自发的，发行商也填开发商。
- "type"：这是什么。"game"：可以单独购买或下载游玩的电子游戏，含免费游戏、抢先体验、重制版、合集；"dlc"：依附于另一款游戏的 DLC、资料片、扩展包、季票；"mini"：微信、抖音、TapTap 等平台内即点即玩的小游戏、H5 游戏；"arcade"：只在街机厅等线下场所运营的街机游戏；"not_game"：不是电子游戏，如软件工具、视频、原声、影视、桌游、实体玩具、赛事。
- "idle"：是否挂机类或桌面挂件类，即玩家通常长时间开着不关、在线人数因此虚高的游戏。包括两类：一是放置挂机（Idle、Incremental），放着不管也会自动推进；二是桌面宠物、桌面挂件、屏幕边角陪伴类，常驻桌面或任务栏，不论是否靠打字、点击推进都算。塔防、自走棋、自动战斗、模拟经营、卡牌收集等需要专门打开来玩的不算。
- "released"：首次正式发售的时间（抢先体验也算发售，测试、试玩不算），格式 "YYYY-MM-DD"，只知道年月写 "YYYY-MM"，只知道年份写 "YYYY"。有商店信息的填 null；没有的从报道里读，报道没写的按你对这款游戏确切的了解填写，比如多年前发售、现在才被报道的老游戏写它当年的发售时间；还没发售或不知道填 null，不要猜。
- "reason"：一句话说明类型和开发商、发行商的依据。
报道可能顺带提到别的游戏：报道主角是另一款游戏（续作、前作、同系列、同公司的其他作品）的事实不要用。
只输出一个 JSON 对象：{"developers": [...], "publishers": [...], "type": "game", "idle": false, "released": null, "reason": "一句话"}。${QUOTE_RULE}`;

export function judgeGameUserPrompt(game: {
  name: string;
  nameZh: string | null;
  steam: {
    developers: readonly string[];
    publishers: readonly string[];
    genres: readonly string[];
    description: string | null;
  } | null;
  reports: readonly GameReportText[];
}): string {
  return [
    `名称：${game.name}${game.nameZh ? `（${game.nameZh}）` : ''}`,
    ...(game.steam
      ? [
          'Steam 商店信息：',
          `- 开发商：${game.steam.developers.join('、') || '未写'}`,
          `- 发行商：${game.steam.publishers.join('、') || '未写'}`,
          `- 类型标签：${game.steam.genres.join('、') || '无'}`,
          `- 简介：${game.steam.description ?? '无'}`,
        ]
      : ['还没有 Steam 商店页']),
    ...(game.reports.length ? ['以它为主角的报道：', ...reportLines(game.reports)] : ['没有报道']),
  ].join('\n');
}

export function gameBlurbSystem(column: string): string {
  return `你在为"电子羊圈"的${column}专栏写一句话，说明这款游戏为什么最近讨论度高。
要求：不超过 50 字；先说它是什么游戏（玩法或题材），再说热在哪里（如 Demo 试玩火、在线人数高、B 站视频多、媒体关注的角度）；不写具体数字，页面上另有每小时更新的数据，写进句子会过时；只陈述给出的事实，不用"爆火""爆款""现象级"之类的词。
给出的报道都以这款游戏为主角，但正文可能顺带提到别的游戏：报道主角是另一款游戏（续作、前作、同系列、同公司的其他作品）的事实不要用，拿不准是不是这款游戏的事就不写。
${GAME_NAME_RULE}
只输出一个 JSON 对象：{"blurb": "一句话"}。${QUOTE_RULE}`;
}

export function gameBlurbUserPrompt(game: {
  name: string;
  nameZh: string | null;
  description: string | null;
  status: string;
  signals: readonly string[];
  reports: readonly GameReportText[];
}): string {
  return [
    `游戏：${game.nameZh ? `《${game.nameZh}》（${game.name}）` : `《${game.name}》`}`,
    `状态：${game.status}`,
    `简介：${game.description ?? '无'}`,
    `最近 ${GAME_WINDOW_DAYS} 天的数据：${game.signals.join('，') || '无'}`,
    ...(game.reports.length ? ['以它为主角的报道：', ...reportLines(game.reports)] : []),
  ].join('\n');
}

export const MAIN_GAMES_SYSTEM = `你在为"电子羊圈"的游戏专栏判断一篇报道的主角。给你报道的标题、中文摘要和几款游戏，选出这篇报道的主角是其中哪几款。
${GAME_MAIN_RULE}
同名不等于同一款：报道讲的是同系列的另一作、同名的另一款游戏时，不要选。
只输出一个 JSON 对象：{"main": [游戏编号, ...]}，都不是主角时 {"main": []}。`;

export function mainGamesUserPrompt(input: {
  title: string;
  summary: string | null;
  games: readonly { name: string; nameZh: string | null }[];
}): string {
  return [
    `标题：${input.title}`,
    `摘要：${input.summary ?? '无'}`,
    '',
    '游戏：',
    numbered(input.games.map((g) => (g.nameZh ? `《${g.nameZh}》（${g.name}）` : `《${g.name}》`))),
  ].join('\n');
}

export type GameMatchTarget = 'steam' | 'taptap' | 'rawg';

const MATCH_TARGETS: Record<GameMatchTarget, { goal: string; place: string; fields: string }> = {
  steam: {
    goal: '找 Steam 商店页',
    place: 'Steam',
    fields: '名称、开发商、发行商、发售日、商店简介',
  },
  taptap: { goal: '找封面图，先要在 TapTap 上认出它', place: 'TapTap', fields: '名称、开发商' },
  rawg: {
    goal: '找封面图，先要在 RAWG 游戏库里认出它',
    place: 'RAWG',
    fields: '名称、发售日、平台',
  },
};

export function gameMatchSystem(target: GameMatchTarget): string {
  const { goal, place, fields } = MATCH_TARGETS[target];
  return `你在为"电子羊圈"的游戏专栏给一款游戏${goal}。给你这款游戏的名字、以它为主角的报道，以及按名字在 ${place} 上找到的候选（${fields}），判断哪个候选就是报道里的这款游戏。
同名的仿作、蹭名字的游戏、同系列的另一作、这款游戏的 DLC、原声或试玩版都不算；报道里的开发商、题材、发售时间和候选对不上的不算。${place} 上的名字常比报道里的多出版本词或前缀（重制版、年度版、完全版、Remastered、Definitive Edition、开发商名等）：发售日和开发商对得上原作的，就是这款游戏原来的条目，算它；发售日晚很多、单独上架的重制版和合集不算。拿不准就选 0。
只输出一个 JSON 对象：{"match": 候选编号}，都不是时 {"match": 0}。`;
}

export function gameMatchUserPrompt(input: {
  target: GameMatchTarget;
  name: string;
  nameZh: string | null;
  aliases: readonly string[];
  reports: readonly GameReportText[];
  candidates: readonly {
    name: string;
    developers: readonly string[];
    publishers: readonly string[];
    release: string | null;
    description: string | null;
  }[];
}): string {
  const field = (label: string, value: string | null) => (value ? `｜${label}：${value}` : '');
  return [
    `游戏：${input.name}${input.nameZh ? `（${input.nameZh}）` : ''}${input.aliases.length ? `，其他写法：${input.aliases.join('、')}` : ''}`,
    ...(input.reports.length
      ? ['以它为主角的报道：', ...reportLines(input.reports)]
      : ['没有报道']),
    '',
    `${MATCH_TARGETS[input.target].place} 上的候选：`,
    numbered(
      input.candidates.map(
        (c) =>
          `${c.name}${field('开发商', c.developers.join('、') || '未写')}${c.publishers.length ? field('发行商', c.publishers.join('、')) : ''}${field('发售', c.release ?? '未知')}${c.description ? `\n   ${c.description}` : ''}`,
      ),
    ),
  ].join('\n');
}

export const EARNINGS_SYSTEM = `你读上市公司在交易所披露的一份文件，判断它是不是财报，是的话抄出核心数字、写中文要点。
财报：季报、半年报、年报，或对应的业绩公告、财报新闻稿。业绩预告、业绩快报、盈利预警、"将于某日发布财报"的通知、电话会安排都不是财报，isEarningsReport 填 false，其余字段填 null。

报告期：
- periodEnd 是这份财报覆盖的期间的最后一天，YYYY-MM-DD。
- periodLabel 用中文、照公司的口径：自然年的写"2026 年第三季度""2026 年半年度""2026 年度"；财年和自然年不一致的写"2027 财年第二季度"，财年是哪一年照原文的叫法（原文写 FY2025、fiscal year 2025 就是 2025 财年，不要按结束的年份改）。同时披露第四季度和全年的，写"2026 年第四季度及全年"。
- 季度财报的数字取单季的，不取年初至今累计的；半年报、年报取整个期间的。"第四季度及全年"取第四季度那三个月的，不要取全年的；原文只给了全年的数、没有单列第四季度的，才取全年的。

数字（revenue 营业收入，netIncome 归属于上市公司股东的净利润，segmentRevenue 重点业务收入）：
- 同一个数在原文里有精确的写法（财务报表里的 30,563.7 百万）和四舍五入的写法（正文里的 30.6 billion）时，抄精确的那个，unit 跟着它走。
- amount 照原文抄，只写数字（可以带千分位逗号和小数点），不带负号、货币符号和单位，不要换算、不要四舍五入。原文写"8.32 billion"就填 "8.32"，unit 填 "billion"；写"832,150 千元"就填 "832,150"，unit 填 "thousand"。
- unit 是 amount 的单位：one（元）、thousand（千）、wan（万）、million（百万）、yi（亿）、billion（十亿）。表格的单位看表头，如"单位：元""in millions""RMB in thousands"。
- 亏损或负数时 negative 填 true。
- previous 是上年同期的同一个数，照原文抄，单位要和 amount 一样；原文没有就填 null。previousNegative 同理。
- yoy 是原文写明的同比变化百分比（"同比增长 6.1%""increased by 6.1% year-over-year"、表格里的"同比增减"一栏），只写数字，下降时 yoyNegative 填 true。原文写了就一定要填，哪怕 previous 也填了；原文没写就填 null，不要自己算。和上一季度比的环比不是同比，不要填。
- netIncome 用按会计准则（GAAP、IFRS、中国企业会计准则）的数，不要用 non-GAAP 或"经调整"的。
- segmentRevenue 是用户消息里指定的那个重点业务分部（如游戏业务、数据中心、智能云）的收入：只在原文单独披露了这个分部的收入时才填，label 写原文对这个分部的叫法（译成简体中文，如"游戏及相关增值服务""数据中心""智能云"）；整家公司都是这项业务、没有单列的，或用户消息写"重点业务：无"的，填 null。不要拿别的分部充数。
- 哪一项原文里找不到，就把那一项填 null，不要估。
- currency 是这些金额的币种：CNY、USD、HKD、JPY 等。

要点：
- 中文里写金额时换算要对：1 billion 是 10 亿，1 million 是 100 万，1 trillion 是 1 万亿；"3,429.4 billion yen"是 3.43 万亿日元，不是 3,429 亿日元。拿不准就照原文的数字和单位写。
- summaryZh：一句话概括这份财报，80 字以内，带上最要紧的一两个数字。
- 原文是繁体中文或外文的，periodLabel、label、summaryZh、keyPoints 都写成简体中文；游戏名、产品名用通行的中文译名，没有就保留原文。
- keyPoints：3 到 5 条中文要点，每条 60 字以内，讲收入结构、重点产品的表现、利润变化的原因、管理层给的指引或回购分红；只写原文里有的，不评论、不预测。

只输出一个 JSON 对象：{"isEarningsReport": true, "periodEnd": "2026-09-30", "periodLabel": "2026 年第三季度", "currency": "CNY", "revenue": {"amount": "8.32", "unit": "billion", "negative": false, "previous": null, "previousNegative": false, "yoy": "8", "yoyNegative": false}, "netIncome": {...}, "segmentRevenue": {"label": "移动游戏", "amount": "1.41", "unit": "billion", "negative": false, "previous": null, "previousNegative": false, "yoy": "7", "yoyNegative": true}, "summaryZh": "…", "keyPoints": ["…"]}。${QUOTE_RULE}`;

export function earningsUserPrompt(input: {
  company: string;
  segment: string | null;
  title: string;
  disclosedOn: string;
  text: string;
}): string {
  return `公司：${input.company}
重点业务：${input.segment ?? '无'}
文件标题：${input.title}
披露日期：${input.disclosedOn}

文件开头的内容：
${input.text}`;
}

export function ossSystemPrompt(
  categories: readonly { slug: string; name: string; hint: string }[],
) {
  return `你在为"电子羊圈"的开源项目专栏给 GitHub 仓库分类。专栏只收和 AI 或游戏相关的软件项目，类别如下：
${categories.map((c) => `- ${c.slug}（${c.name}）：${c.hint}`).join('\n')}

规则：
- 每个仓库只放进一个最贴切的类别；和 AI、游戏都不沾边的（通用前端框架、数据库、运维工具等）category 填 null。
- 资源合集、awesome 列表、教程、课程、面试题、论文清单、提示词合集这类不是软件项目的，category 填 null。
- 只是用了 AI 的普通应用，按它的用途判断：AI 写作、翻译、搜索类应用算 apps；和 AI、游戏无关的就填 null。
- descriptionZh 用一句中文说清这个项目是什么、做什么用，40 字以内，不要照抄英文，不写"一个……的项目"这种套话；category 为 null 时也要写。
- 只依据给出的信息判断，拿不准是否相关就填 null。

只输出一个 JSON 对象：{"projects": [{"id": 编号, "category": "类别 slug 或 null", "descriptionZh": "中文简介"}]}，每个给出的仓库都要有一项。${QUOTE_RULE}`;
}

export function ossUserPrompt(
  repos: readonly {
    fullName: string;
    description: string | null;
    language: string | null;
    topics: readonly string[];
  }[],
): string {
  return repos
    .map(
      (repo, index) =>
        `${index + 1}. ${repo.fullName}${repo.language ? `（${repo.language}）` : ''}\n   ${repo.description ?? '（没有简介）'}${repo.topics.length > 0 ? `\n   topics：${repo.topics.slice(0, 12).join(', ')}` : ''}`,
    )
    .join('\n');
}

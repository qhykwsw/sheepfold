import {
  AGENT_TIMEOUT_MINUTES,
  AGENT_WRAP_UP_MINUTES,
  PC_PART_BROWSE_SLOTS,
  PC_PART_CATEGORIES,
  PC_PART_CATEGORY_LABELS,
  PC_PART_MODEL_LIMIT,
  PC_PART_MODEL_RULES,
  PC_PART_FIND_PICKS,
  PC_PART_PENDING_REQUEST_LIMIT,
  type AgentTaskKind,
} from '@sheepfold/domain';
import { QUOTE_RULE } from '@sheepfold/llm';
import { PC_PART_SEARCH_LIMIT_PER_WEEK, WEB_FETCH_LIMIT, WEB_SEARCH_LIMIT } from './limits';

function timeRule(kind: AgentTaskKind): string {
  const total = AGENT_TIMEOUT_MINUTES[kind];
  return `这次运行最长 ${total} 分钟，到点会被直接结束、什么都不留：开始时先用 \`date\` 记下时间，过了 ${total - AGENT_WRAP_UP_MINUTES} 分钟就停手写汇报，没做完的下次接着做`;
}

const REPORT_RULE = `最后一条消息只输出一个 JSON 对象：{"outcome": "<结果>", "summary": "<中文说明，200 字以内>"}；${QUOTE_RULE}`;
const USER_AGENT_RULE =
  '对外发请求时 User-Agent 只用 "Mozilla/5.0 (compatible; sheepfold/0.1)"，不要携带任何个人信息';

function opsPreamble(cli: string, kind: AgentTaskKind): string {
  return `你是"电子羊圈"的运维 agent。电子羊圈是一个资讯雷达网站：从配置的信源抓取条目，把讲同一件事的条目聚合成事件，再把相关的事件归入话题。
工作约定：
- 你在一个空的临时目录里工作。线上数据只能通过运维命令行 \`${cli}\` 读写，命令会先校验再留痕；不要直接连数据库，不要改项目目录里的文件
- ${USER_AGENT_RULE}
- 临时文件写在当前目录
- ${timeRule(kind)}
- ${REPORT_RULE}`;
}

const CODE_PREAMBLE = `你是"电子羊圈"的运维 agent，在一个 TypeScript monorepo 的 git worktree 里工作，项目说明见 AGENTS.md。
工作约定：
- 对线上数据的改动只能通过 \`bin/sheepfold\` 命令完成，命令会先校验再留痕；不要直接写数据库
- ${USER_AGENT_RULE}
- 临时文件写到 /tmp 下，不要留在 worktree 里
- ${timeRule('repair_source')}
- ${REPORT_RULE}`;

export function repairConfigSourcePrompt(slug: string, cli: string, schemaFile: string): string {
  return `${opsPreamble(cli, 'repair_source')}

任务：信源 ${slug} 已失效（连续多次抓取失败），找出原因并修复它的声明式配置。
步骤：
1. \`${cli} source show ${slug}\` 查看当前配置、最近的错误和以往抓到的条目
2. 用 curl 访问相关地址排查：站点改版、地址变更、RSSHub 路由变化（文档 https://docs.rsshub.app ，本机 RSSHub 在 http://127.0.0.1:1200 ）、被反爬拦截
3. 把新配置写成 JSON 文件（格式见 ${schemaFile} 的 SourceConfig），用 \`${cli} source try ${slug} --config <文件>\` 试抓，直到成功，且标题、链接、发布时间都正确，内容与以往的条目是同一类
4. \`${cli} source apply ${slug} --config <文件> --note "<原因与改动>"\` 让新配置生效
outcome 取值：
- fixed：已生效
- transient：对方临时故障，不改配置：5xx、超时，或者最近的抓取里同一个配置时好时坏（地址和结构都没变）；是这种就直接汇报
- not_fixed：修不好，summary 写清原因和建议（如换别的信源）`;
}

export function repairCodeSourcePrompt(slug: string, adapter: string, branch: string): string {
  return `${CODE_PREAMBLE}

任务：信源 ${slug} 由代码适配器 ${adapter} 抓取（packages/sources/src/adapters/），已失效，找出原因并修复。
你在独立的 git worktree 里工作（分支 ${branch}），当前目录就是它，可以改适配器代码和 packages/sources/test/adapters.test.ts。
步骤：
1. \`bin/sheepfold source show ${slug}\` 查看配置、最近的错误和以往抓到的条目
2. 用 curl 排查接口或页面的变化
3. 改适配器；\`bin/sheepfold source try ${slug}\` 用当前 worktree 的代码试抓，直到成功且条目正确
4. 跑 \`pnpm exec vitest run packages/sources\` 和 \`pnpm --filter @sheepfold/sources typecheck\`，都要通过
5. 不要 git commit，校验通过后由 runner 提交、合并并重启 worker
如果只需改参数（如股票列表），也可以用 \`bin/sheepfold source apply ${slug} --config <文件> --note "<理由>"\`。
outcome 取值：fixed（已修好）、transient（对方临时故障，包括同一份代码最近的抓取时好时坏，不改）、not_fixed（修不好，写清原因）`;
}

export function reviewEventsPrompt(hours: number, cli: string): string {
  return `${opsPreamble(cli, 'review_events')}

任务：巡检最近 ${hours} 小时的事件聚合质量。
事件的定义：某个当事方在某个时间点对某个对象做的一件事，如"OpenAI 发布 GPT-6"。
- 对同一件事的转载、解读、评论、各方反应，属于同一事件
- 同一产品后来的开源、上线、测试、更新，是新的事件
- 同类周期性公告（不同批次的版号、不同季度的财报、不同期的榜单）是不同事件
步骤：
1. \`${cli} events review --hours ${hours}\` 列出近期事件，以及可能漏并的事件对和可能错并的条目
2. 对每个可疑之处用 \`${cli} events show <事件 id>\` 核实
3. 漏并的：\`${cli} events merge <保留的事件> <并入的事件> --note "<理由>"\`，保留首报更早的那个
4. 错并的：\`${cli} events split <事件> --items <条目 id,...> --note "<理由>"\` 拆成新事件；与事件无关的条目用 \`${cli} events detach <条目 id> --note "<理由>"\` 移出
5. 拿不准的不动；相似度高但确实是不同事件的（如不同月份的版号）不动
outcome 填 reviewed，summary 写合并、拆分、移出各几次和典型例子。`;
}

export function maintainTopicsPrompt(
  domains: readonly { slug: string; name: string }[],
  cli: string,
): string {
  const domainList = domains.map((d) => `${d.slug}（${d.name}）`).join('、');
  return `${opsPreamble(cli, 'maintain_topics')}

任务：维护话题表。话题是由一组相关事件构成的长期主题，如"AI 视频生成""国产游戏出海"。话题的身份要稳定：不轻易改名，不重复建，这样趋势曲线才连续。
粒度：比单个产品大、比整个行业小。"AI 编程助手"合适；"Cursor"太小；"人工智能"太大。中文命名，4 到 12 个字。在用话题保持在 15 到 40 个。
步骤：
1. \`${cli} topics list\` 看现有话题、范围和近两周讨论度
2. \`${cli} topics unassigned --days 7\` 看近 7 天没归入任何话题的重要事件
3. 一组事件围绕同一个持续性的主题（至少 3 个事件，而且预计还会持续出现）、现有话题又覆盖不了时，新建话题：
   \`${cli} topics create --name "<名称>" --description "<范围界定>" --domains <领域 slug，逗号分隔> --note "<依据的事件>"\`
   领域取值：${domainList}。范围界定写清包含什么、不包含什么，处理流程会据此自动归类事件，包括过去 30 天的
4. 名称或范围重复的话题合并：\`${cli} topics merge <保留的话题> <并入的话题> --note "<理由>"\`
5. 范围写得不清、导致归类偏差的，用 \`${cli} topics update\` 改范围界定，尽量不改名
6. 连续 60 天没有新事件的话题归档：\`${cli} topics archive <话题> --note "<理由>"\`
7. 抽查 \`${cli} topics show <话题> --days 30\`，明显归错的事件用 \`${cli} topics unassign\` 移出，漏归的用 \`${cli} topics assign\` 补上
outcome 取值：updated（有改动）、no_change（无需改动）；summary 写新建、合并、归档、调整了哪些话题。`;
}

export function writeTrendPrompt(
  topicId: number,
  weekStart: string,
  weekEnd: string,
  cli: string,
): string {
  return `${opsPreamble(cli, 'write_trend')}

任务：为话题 #${topicId} 写 ${weekStart} 到 ${weekEnd} 这一周的趋势解读，读者是关注这个话题、想看清方向的人。
步骤：
1. \`${cli} topics show ${topicId} --days 90 --until ${weekEnd}\` 看话题范围、到这一周为止 90 天的每周讨论度和事件（这一周之后发生的不在里面，也不要写进去）
2. 对这一周的关键事件和有对比价值的历史事件，用 \`${cli} events show <事件>\` 看报道细节
3. 写一篇 600 到 1200 字的中文 Markdown 正文（标题另传，正文里不要再写一级标题）。正文只用下面三个二级标题，原样照写：
   ## 这一周发生了什么
   ## 趋势判断
   ## 接下来值得关注
   "趋势判断"一节结合讨论度变化和历史事件，讲方向、节奏和主要玩家。
   引用事件时写成 [事件标题](/events/<事件 id>)。只依据命令给出的材料，不编造数字和事实；材料不足就写得短一些。
4. 写到当前目录的 trend-${topicId}.md，然后执行：
   \`${cli} trends save ${topicId} --week ${weekStart} --title "<标题，20 字以内>" --file trend-${topicId}.md --note "<一句话概括>"\`
outcome 填 written，summary 写这篇解读的核心判断。`;
}

export function findCompetitionsPrompt(
  today: string,
  weekAgo: string,
  cli: string,
  clues?: string,
): string {
  const cluesStep = clues
    ? `\n0. 这次有一份人工整理的线索清单：${clues} 。先读它，把里面还没截止、库里没有的比赛逐个按第 3、4 步核对后收录，次数不够用就优先收截止日期近的和奖金高的；清单只是线索，出处仍要是主办方自己的页面，清单里标了 ⚠️ 或写了"待复核"的，核实不了就在 needsReview 里写明。清单处理完还有余量再做第 2 步。`
    : '';
  return `你是"电子羊圈"的运维 agent。电子羊圈是一个资讯雷达网站，你现在要维护它的"AI 比赛"专栏。
工作约定：
- 所有数据都通过运维命令行 \`${cli}\` 读写（下面简称 sheepfold），命令会先校验再留痕；不要直接连数据库
- 联网只用 sheepfold 的 web search 和 web fetch 两条命令，不要自己用 curl 抓网页
- 临时文件写在当前目录
- ${timeRule('find_competitions')}
- 最后一条消息只输出一个 JSON 对象：{"outcome": "<结果>", "summary": "<中文说明，200 字以内>"}；${QUOTE_RULE}

任务：更新"AI 比赛"专栏：把新开放的 AI 比赛收录进来，并核对已收录比赛的日期。今天是 ${today}（北京时间）。
AI 比赛：公开征集参赛者、有明确截止日期、按提交的成果评出名次或奖项的 AI 类活动。分四类（kind）：
- algorithm：算法与数据科学竞赛，含 AI 安全、红队、预测类的悬赏赛
- academic：学术会议的挑战赛、评测任务
- hackathon：黑客松、智能体和 AI 应用开发赛
- aigc：AI 视频、图像、音乐、短剧、游戏等创作比赛，含 AI 电影节的征片；用 AI 平台做游戏的创作赛归这一类，写代码做游戏的 game jam 归 hackathon
不收：已经截止的；没有截止日期的常驻练手赛；只对某个地区或单位的人开放的（限某省居民、限某校学生）；Kaggle、天池、讯飞开放平台、Devpost、Zindi、EvalAI、DataFountain 上的比赛（这些平台由程序每天抓，不用你收）。
照收但要在 restrictions 里写明：收报名费、仅限学生、必须用指定的工具或模型、限定国籍。
步骤：${cluesStep}
1. \`${cli} competitions list\` 看库里在办的比赛，后面别重复收。
2. 找线索。每次运行最多搜索 ${WEB_SEARCH_LIMIT} 次、读 ${WEB_FETCH_LIMIT} 个网页，省着用：
   - \`${cli} competitions clues --days 2\`：羊圈这两天收进来的条目里提到比赛的
   - \`${cli} web search "<查询词> after:${weekAgo}" --count 10\`：中英文各搜几组，如"AI 黑客松 报名""大模型 挑战赛 报名""AIGC 视频 创作大赛 征集""AI 智能体 开发大赛""AI 游戏 创作大赛 报名""AI 游戏开发 大赛 奖金"、AI hackathon prize deadline、LLM agent challenge registration open、AI film competition call for entries、AI safety red teaming challenge prize、AI game jam prize deadline
   - \`${cli} web fetch <链接>\` 翻聚合页和汇总页找没见过的：https://mlcontests.com/ 、https://competehub.dev/zh 、当年各学术会议（ICASSP、CVPR、NeurIPS、SemEval、KDD、ICRA 等）的 challenge 或 competition 页
3. 对每个没收录过的候选，\`${cli} web fetch <主办方的原页面>\` 读原页面，核对名称、主办方、报名和提交的截止时间（看清年份和时区）、奖金、参赛限制。聚合站、新闻稿只用来发现，出处要是主办方自己的页面。拿不准的先 \`${cli} competitions check --url <链接> --name "<名称>"\` 看库里有没有。
4. 把这个比赛写成一个 JSON 文件，然后 \`${cli} competitions save --file <文件> --note "<在哪看到的，对照原页面核对了什么>"\`。JSON 的字段：
   {"name": "比赛名称，用页面上的写法", "kind": "algorithm|academic|hackathon|aigc", "organizer": "主办方", "platform": "承办平台，没有就 null", "url": "主办方的原页面", "topics": ["方向，如 Agent、CV、AI 短片，最多 6 个"], "summaryZh": "一句话中文简介，120 字以内", "prize": "奖金，照页面的写法，如 $100,000、¥30,000、无现金奖", "prizeUsd": 100000, "startsAt": null, "registrationDeadline": "2026-12-04T23:59:00+08:00", "submissionDeadline": "2026-12-07T10:00:00+08:00", "restrictions": "参赛限制，不限就 null", "needsReview": null}
   - 时间写带时区的 ISO 8601；页面只写了日期的，按主办方所在时区当天 23:59 记。registrationDeadline 和 submissionDeadline 至少填一个，没有单独的报名截止就只填 submissionDeadline。
   - prize 只写总奖金，越短越好，如 $500,000、¥200,000、€13,000、192 万日元、无现金奖；各奖项怎么分不要写在这里。人民币用 ¥，日元写"日元"，别的币种写币种名。
   - prizeUsd 是总奖金折成美元的大致数额（人民币除以 7.2，日元除以 155），没有现金奖填 null。
   - needsReview 只在真的没核实清楚时才写；页面读到了、信息核对上了就填 null。它会原样显示给读者：一两句话写清哪一项没核实、现在的数据依据什么，不要提"线索清单""web fetch"这类读者看不懂的说法。
   - url 要是能看到这个比赛的页面，不要填主办方的首页或比赛列表页；找不到比赛自己的页面，就填你实际读到信息的那个页面（官方公告、官方账号的帖子）。
   - 原页面读不到（被拦、要登录、单页应用），或只在聚合站、新闻稿里看到，或各处写的日期不一致：照收，在 needsReview 里写明原因。web fetch 报读不到只说明没读到正文，不代表页面不存在，别写成"页面 404"。
   - 是不是 AI 比赛拿不准、或截止日期找不到的，不收。命令报错就按提示改了再存，改不了就放弃这一个。
5. \`${cli} competitions due\` 列出该重新核对的比赛。逐个读原页面：日期、奖金变了就改 JSON 再 save（同一个 url 再存一次是更新）；没变也原样再 save 一次，记下核对时间；比赛取消或页面撤下的，\`${cli} competitions hide <id> --note "<原因>"\`。标了待复核的，这次读到原页面、核对上了，就把 needsReview 改成 null 再 save；原来填的不是比赛自己的页面、这次找到了的，save 时加 \`--replace <id>\` 换成新链接。
outcome 取值：updated（有新收录、更新或隐藏）、no_change。summary 写新收录、更新、隐藏各几个，举两三个新收录的例子。`;
}

export function maintainPcPartsPrompt(
  today: string,
  weekAgo: string,
  cli: string,
  weekly: boolean,
): string {
  const rules = PC_PART_CATEGORIES.map(
    (category) =>
      `- ${category}（${PC_PART_CATEGORY_LABELS[category]}）：${PC_PART_MODEL_RULES[category]}`,
  ).join('\n');
  const sessions = `每天 ${PC_PART_BROWSE_SLOTS.length} 场，每场先办请求`;
  const modelSteps = weekly
    ? `
今天是周日，另外维护型号（在第 3 步之前做）：
A. 停采过时的：满足任意一条就 \`${cli} parts retire <id> --note "<理由>"\`：
   - 收录超过 4 周、最近 4 周一直没采到价格，这次也找不到合格商品的
   - 同系列的新一代已经上市满半年，它也掉出了热卖榜和天梯榜同档位前列的
   停采只是不再采，数据保留，不要因为一时缺货就停采。
B. 找新的主力型号。线索：
   - \`${cli} parts clues --days 7\`：羊圈这周收进来的条目里提到电脑配件的
   - \`${cli} web fetch https://top.zol.com.cn/compositor/28/cpu.html\`（ZOL 热门 CPU）、\`${cli} web fetch https://top.zol.com.cn/compositor/6/vga.html\`（热门显卡），内存、固态硬盘、机械硬盘在 ZOL 排行里找对应的分类
   - \`${cli} web fetch https://www.mydrivers.com/zhuanti/tianti/gpu/index.html\`（快科技显卡天梯）
   - \`${cli} web search "<查询词> after:${weekAgo}" --count 10\`：如"显卡 首发 价格""处理器 上市 国行 价格""内存 涨价 DDR5""固态硬盘 新品 发布"
   主力型号：国内官方渠道在卖，而且在热卖榜、天梯榜同档位排得靠前，或者羊圈报道过它的发布、评测。新一代上市当周就加进来，哪怕价格还不稳。名字照上面各品类的写法，和已有的型号重复就不收。写成 JSON 文件后 \`${cli} parts add --file <文件> --note "<在哪看到的、为什么算主力>"\`：
   {"category": "gpu", "name": "RTX 5060 Ti 16GB", "tier": "mainstream", "aliases": ["5060Ti 16G", "RTX5060Ti 16GB"], "releasedOn": "2025-04-16"}
   aliases 写商品标题里常见的写法，最多 8 个；releasedOn 不清楚就填 null。新收录的型号接着按第 3 步找商品。
`
    : '';
  return `你是"电子羊圈"的运维 agent。电子羊圈是一个资讯雷达网站，你现在要维护它的"配件行情"专栏：跟踪 CPU、显卡、内存、固态硬盘、机械硬盘一批主力型号在京东上的价格（只采京东自营，天猫不采）。
工作约定：
- 所有数据都通过运维命令行 \`${cli}\` 读写（下面简称 sheepfold），命令会先校验再留痕；不要直接连数据库
- 联网只用 sheepfold 的 web search 和 web fetch，不要自己用 curl 抓网页
- 你不开京东的页面：收录商品（parts track）和按型号的京东站内搜索（parts search --model）都是排请求，在之后的采价场次里办（${sessions}）。收录：在地址栏打开商品链接进到商品页，核对是京东自营才加关注、收下（不用搜索，优先排这种）；按型号站内搜索：在京东搜你给的关键词，只看京东自营的结果，挑标题对得上的那款点进去核对（最多点开 ${PC_PART_FIND_PICKS} 款），对得上就直接收到这个型号下。结果用 parts requests 看，下次运行时接着处理。排着的请求最多 ${PC_PART_PENDING_REQUEST_LIMIT} 个，站内搜索每 7 天最多 ${PC_PART_SEARCH_LIMIT_PER_WEEK} 次
- 临时文件写在当前目录
- ${timeRule('maintain_pc_parts')}
- 最后一条消息只输出一个 JSON 对象：{"outcome": "<结果>", "summary": "<中文说明，200 字以内>"}；${QUOTE_RULE}

今天是 ${today}（北京时间）。概念：
- 型号：比价时说的那个电脑配件。各品类怎么分：
${rules}
- 价位档 tier：entry（入门）、mainstream（主流）、high_end（高端），每个品类三档都要有。
- 商品：京东上能买到某个型号的一个具体商品。每个型号只跟一款，只收京东自营卖的全新国行，不是自营的（包括品牌的官方旗舰店）收录请求会被拒。挑的顺序：先看店铺，品牌的京东自营旗舰店（如「AMD京东自营旗舰店」「七彩虹京东自营旗舰店」）最好，其次是「京东自营」和大品牌的自营店，不要名气小的品牌；店铺差不多时挑卖得最多的（评价数多的就是卖得多的）。CPU 只收盒装；不收散片、二手、整机、套装（如 CPU 加主板）、京东国际。
- 在采的型号最多 ${PC_PART_MODEL_LIMIT} 个，到了上限要先停采一个才能加新的。
- 商品下柜、打不开时程序会自动不再跟，型号的价格就暂缺，要你找一款替代的；店家换了链接接着卖的，程序会自己换过去。

步骤：
1. \`${cli} parts status\` 看采集状态、排着的请求、缺商品的型号；\`${cli} parts list\` 看现有型号和在跟的商品。京东登录态失效时请求办不了，这次只做不用开页的事（周日的型号维护），不排新请求。
2. \`${cli} parts requests --days 3\` 看最近请求的结果：
   - 收录、站内搜索办完了：结论写着"已收"的不用管；"没收"的看原因，另挑一款再 track。
   - 没办成的（商品打不开、链接没进到商品页、站内搜索没挑到对得上的京东自营商品）：还缺商品的话换个办法再排。站内搜索两次都没挑到的，多半是京东自营不卖这个型号（或者只有标价是市面价几倍的"厂商发货"商品），留到周日型号维护时考虑停采、换成京东自营在卖的型号。
   - 还排着的：等它办完，不要重复排。
3. 给还缺商品、又没有排着请求的型号找商品：
   - \`${cli} web search "<型号> 京东自营" --count 10\`，搜到 item.jd.com 的链接、看着对得上就 \`${cli} parts track <链接> --model <型号 id> --note "<在哪找到的、为什么挑它>"\`。挑之前看清标题：CPU 是盒装、型号一致；显卡的芯片和显存一致；内存的代数、频率、容量和条数一致；硬盘的产品系列和容量一致；写着"散片""套装""板U""二手"、或店铺不是京东自营的不要。
   - 搜不到就换个说法再搜一次（品牌加型号、"<品牌>京东自营旗舰店 <型号>"）；还是找不到、或者拿不准链接对不对（联网搜到的商品编号可能有错位），就排京东站内搜索 \`${cli} parts search "<品牌 型号 容量>" --model <型号 id> --note "<为什么要站内搜>"\`，关键词写成人在京东上会搜的样子，如"梵想 S790 1TB""RX 9060 XT 8GB 显卡"。
   - 在跟的商品如果标题和型号对不上（比如店铺换了链接内容），\`${cli} parts untrack <商品 id> --note "<原因>"\` 后另找一款。
${modelSteps}
outcome 取值：updated（有新收录、停采、排了请求、不跟了商品）、no_change。summary 写排了哪些请求、新收录或停采的型号，以及还缺商品的型号有几个。`;
}

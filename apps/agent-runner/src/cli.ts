import { createDb, requireEnv } from '@sheepfold/db';
import { AgentTask, EARNINGS_WINDOW_DAYS, PC_PART_PENDING_REQUEST_LIMIT } from '@sheepfold/domain';
import { createWebTools, requireGatewayKey } from '@sheepfold/llm';
import { enqueueAgentTask, enqueueEarningsBackfill, startQueue } from '@sheepfold/queue';
import { createHostThrottle, extractPage, fetchSource } from '@sheepfold/sources';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CommandError } from './commands';
import { demoSync } from './demo';
import {
  eventsDetach,
  eventsMerge,
  eventsReview,
  eventsShow,
  eventsSplit,
  DEFAULT_REVIEW_HOURS,
} from './events';
import { itemsRequeueFailed } from './items';
import { llmLogin } from './llm';
import { parseConfig, sourceApply, sourceShow, sourceTry } from './sources';
import {
  topicsArchive,
  topicsAssign,
  topicsCreate,
  topicsList,
  topicsMerge,
  topicsShow,
  topicsUnassign,
  topicsUnassigned,
  topicsUpdate,
  trendsSave,
} from './topics';
import { gamesEvalMentions, gamesRerun } from './games';
import {
  partsAdd,
  partsClues,
  partsHide,
  partsList,
  partsRequests,
  partsRetire,
  partsSearch,
  partsCancel,
  partsShow,
  partsStatus,
  partsTrack,
  partsUntrack,
} from './pc-parts';
import {
  competitionsCheck,
  competitionsClues,
  competitionsDue,
  competitionsHide,
  competitionsList,
  competitionsSave,
  type CompetitionDeps,
} from './competitions';
import { webFetch, webSearch } from './web';
import { PC_PART_SEARCH_LIMIT_PER_WEEK, WEB_FETCH_LIMIT, WEB_SEARCH_LIMIT } from './limits';

const DEFAULTS = {
  reviewHours: DEFAULT_REVIEW_HOURS,
  topicDays: 90,
  unassignedDays: 7,
  competitionClueDays: 2,
  partClueDays: 7,
  partRequestDays: 3,
  searchCount: 8,
  backfillDays: EARNINGS_WINDOW_DAYS + 5,
};

const USAGE = `用法：bin/sheepfold <命令>

信源
  source show <slug>                               查看配置、最近的抓取和条目
  source try <slug> [--config <文件>]              试抓（默认用当前配置），不写入任何数据
  source apply <slug> --config <文件> --note <理由>  试抓通过后让新配置生效

事件
  events review [--hours ${DEFAULTS.reviewHours}]                       列出近期事件和可疑的聚合
  events show <事件 id>                            查看事件的全部条目
  events merge <保留的事件> <并入的事件> --note <理由>
  events split <事件> --items <条目,条目> --note <理由>   拆出为新事件
  events detach <条目> --note <理由>               移出所属事件

话题
  topics list                                      在用话题及近两周讨论度
  topics show <话题> [--days ${DEFAULTS.topicDays}] [--until <日期>]  范围、每周讨论度和近期事件；--until 只看到那天（YYYY-MM-DD）为止
  topics unassigned [--days ${DEFAULTS.unassignedDays}]                     近期没归入任何话题的重要事件
  topics create --name <名称> --description <范围> --domains ai,game --note <理由>
  topics update <话题> [--name] [--description] [--domains] --note <理由>
  topics merge <保留的话题> <并入的话题> --note <理由>
  topics archive <话题> --note <理由>
  topics assign <话题> --events <事件,事件> --note <理由>
  topics unassign <话题> <事件> --note <理由>

趋势解读
  trends save <话题> --week <周一日期> --title <标题> --file <Markdown 文件> --note <说明>

条目
  items requeue-failed [--apply --note <理由>]     把因 LLM 网关故障标为失败的条目放回失败的阶段重新处理；
                                                   不带 --apply 只列出会放回哪些，不改数据

AI 比赛
  competitions list [--all]                        在办的比赛，按截止时间排（--all 含已隐藏的）
  competitions check --url <链接> --name <名称>    看库里是不是已经有这个比赛
  competitions clues [--days ${DEFAULTS.competitionClueDays}]                    近几天收进来的条目里提到比赛的，当线索用
  competitions save --file <JSON 文件> --note <出处> [--replace <id>]
                                                   收录或更新一个比赛，先校验；字段见 packages/domain/src/competition.ts 的 CompetitionInput
  competitions due                                 该重新核对日期的比赛
  competitions hide <id> --note <理由>             隐藏一个比赛，之后不再收录

配件行情（京东的页面只在采价场次里开；收录、按型号的站内搜索排成请求，之后的场次里办）
  parts status                                     各平台的采集状态、今天开了多少、下一场的时刻、排着的请求、缺商品的型号
  parts list [--all]                               型号，按品类和档位排，带各平台在跟几款商品（--all 含已隐藏的）
  parts show <型号 id>                             一个型号和它的商品
  parts add --file <JSON 文件> --note <出处>       收录一个型号，字段见 packages/domain/src/pc-parts.ts 的 PcPartModelInput
  parts retire <型号 id> --note <理由>             停采，数据保留
  parts hide <型号 id> --note <理由>               隐藏，之后不再收录
  parts search <搜索词> --model <型号 id> [--note <理由>]
                                                   给缺商品的型号排一次京东站内搜索：场次里挑京东自营、标题对得上的
                                                   那款核对后收下；每 7 天最多 ${PC_PART_SEARCH_LIMIT_PER_WEEK} 次
  parts track <商品链接> --model <型号 id> --note <出处>
                                                   排一个收录请求：开页核对是京东自营就收到型号下（每个型号跟一款）
  parts cancel <请求 id> --note <理由>             撤销一个还排着的请求（换个办法再排时用）
  parts requests [--days ${DEFAULTS.partRequestDays}]                        近几天排的请求和结果（搜到的商品、收没收）
  parts untrack <商品 id> --note <理由>            不再跟一款商品
  parts clues [--days ${DEFAULTS.partClueDays}]                           近几天收进来的条目里提到电脑配件的，当发现新型号的线索
  （排着的请求最多 ${PC_PART_PENDING_REQUEST_LIMIT} 个）

联网（走 WEB_TOOLS_BASE_URL 的搜索和读网页接口；agent 每次运行最多搜 ${WEB_SEARCH_LIMIT} 次、读 ${WEB_FETCH_LIMIT} 个网页）
  web search <查询词> [--count ${DEFAULTS.searchCount}]                  搜索，支持 site: after:2026-11-20 lang:zh "精确短语" -排除词
  web fetch <链接>                                 读一个网页，输出 Markdown；接口读不到时改成直接请求

agent 任务（排进队列，agent-runner 空下来就跑；结果看后台的 Agent 记录）
  agent run review_events                          巡检事件
  agent run maintain_topics                        维护话题
  agent run repair_source <slug>                   修复一个信源
  agent run write_trend <话题 id> --week <周一>    写一个话题某一周的趋势解读，日期是 YYYY-MM-DD
  agent run find_competitions [--clues <文件>]     AI 比赛收录；--clues 给一份线索清单（运行机上的文本文件），
                                                   这次先逐条核对它
  agent run maintain_pc_parts                      配件行情：给缺商品的型号找商品；周日另外加新的主力型号、停采过时的
  agent run browse_pc_parts [--limit <页数>] [--request <请求 id>]
                                                   配件行情：马上开一场截图式采价，不看时段；
                                                   --limit 限这一场最多开几个页面，验证时用 3 就够；
                                                   --request 只办这一个排着的请求，不看别的商品

游戏专栏（独立游戏、大厂游戏）
  games eval-mentions [--labels <文件>] [--limit <条目数>] [--dump <文件>]
                                                   在真实条目上评测媒体计数规则：重新分析标注过的条目、按规则定算不算，
                                                   打印准确率、召回率和错例（默认标注 apps/worker/eval/game-mention-labels.jsonl）；
                                                   --dump 把每一对的判定写成 JSON Lines；
                                                   不写库，要调 LLM 网关
  games rerun [--apply] [--ids <游戏 id,...>]      对在榜和近期上过榜的游戏补 appid、合并同一款游戏的两行、按新规则重新计媒体数、
                                                   重新分类、重写上榜原因，最后列出从独立游戏榜上拿掉的游戏和原因；
                                                   --ids 只重跑这几款（如不在榜、分类还是旧规则下的）；
                                                   不带 --apply 只打印会变的，不改数据

财报
  earnings backfill [--days ${DEFAULTS.backfillDays}]                   让 worker 回补最近一段时间各家公司的财报（平时只看最近几天）

ChatGPT 订阅
  llm login                                        登录 ChatGPT，写进 LLM_CHATGPT_FILE；回调走本机的 1455 端口，
                                                   在别的机器上开浏览器时先 ssh -L 1455:127.0.0.1:1455 过来

演示站
  demo sync                                        让 worker 立即同步一次演示库，等它跑完

配置文件是一个 SourceConfig JSON，格式见 packages/domain/src/source.ts。`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string' },
    note: { type: 'string' },
    hours: { type: 'string' },
    items: { type: 'string' },
    days: { type: 'string' },
    until: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    domains: { type: 'string' },
    events: { type: 'string' },
    week: { type: 'string' },
    title: { type: 'string' },
    file: { type: 'string' },
    apply: { type: 'boolean' },
    clues: { type: 'string' },
    all: { type: 'boolean' },
    url: { type: 'string' },
    count: { type: 'string' },
    replace: { type: 'string' },
    labels: { type: 'string' },
    limit: { type: 'string' },
    dump: { type: 'string' },
    ids: { type: 'string' },
    model: { type: 'string' },
    request: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

const [group, command, ...rest] = positionals;

function id(value: string | undefined, label: string): number {
  const parsed = Number(value?.replace(/^[#i]/, ''));
  if (!Number.isInteger(parsed) || parsed <= 0)
    throw new CommandError(`${label}不对：${value ?? '缺失'}`);
  return parsed;
}

function note(): string {
  if (!values.note?.trim()) throw new CommandError('需要用 --note 说明理由');
  return values.note.trim();
}

async function config() {
  if (!values.config) throw new CommandError('需要用 --config 指定配置文件');
  return parseConfig(await readFile(values.config, 'utf8'));
}

async function run(deps: CompetitionDeps): Promise<{ output: string; ok: boolean }> {
  const ok = (output: string) => ({ output, ok: true });
  switch (`${group} ${command}`) {
    case 'source show':
      return ok(await sourceShow(deps, rest[0] ?? ''));
    case 'source try': {
      const result = await sourceTry(
        deps,
        rest[0] ?? '',
        values.config ? await config() : undefined,
      );
      return { output: result.report, ok: result.ok };
    }
    case 'source apply':
      return ok(await sourceApply(deps, rest[0] ?? '', await config(), note()));
    case 'events review':
      return ok(
        await eventsReview(deps, values.hours ? id(values.hours, '小时数') : DEFAULTS.reviewHours),
      );
    case 'events show':
      return ok(await eventsShow(deps, id(rest[0], '事件 id')));
    case 'events merge':
      return ok(
        await eventsMerge(deps, id(rest[0], '保留的事件'), id(rest[1], '并入的事件'), note()),
      );
    case 'events split': {
      const items = (values.items ?? '')
        .split(',')
        .filter(Boolean)
        .map((v) => id(v, '条目 id'));
      if (items.length === 0) throw new CommandError('需要用 --items 指定要拆出的条目');
      return ok(await eventsSplit(deps, id(rest[0], '事件 id'), items, note()));
    }
    case 'events detach':
      return ok(await eventsDetach(deps, id(rest[0], '条目 id'), note()));
    case 'topics list':
      return ok(await topicsList(deps));
    case 'topics show':
      return ok(
        await topicsShow(
          deps,
          id(rest[0], '话题 id'),
          values.days ? id(values.days, '天数') : DEFAULTS.topicDays,
          values.until,
        ),
      );
    case 'topics unassigned':
      return ok(
        await topicsUnassigned(
          deps,
          values.days ? id(values.days, '天数') : DEFAULTS.unassignedDays,
        ),
      );
    case 'topics create':
      return ok(
        await topicsCreate(
          deps,
          {
            name: values.name ?? '',
            description: values.description ?? '',
            domains: values.domains,
          },
          note(),
        ),
      );
    case 'topics update':
      return ok(
        await topicsUpdate(
          deps,
          id(rest[0], '话题 id'),
          { name: values.name, description: values.description, domains: values.domains },
          note(),
        ),
      );
    case 'topics merge':
      return ok(
        await topicsMerge(deps, id(rest[0], '保留的话题'), id(rest[1], '并入的话题'), note()),
      );
    case 'topics archive':
      return ok(await topicsArchive(deps, id(rest[0], '话题 id'), note()));
    case 'topics assign': {
      const events = (values.events ?? '')
        .split(',')
        .filter(Boolean)
        .map((v) => id(v, '事件 id'));
      if (events.length === 0) throw new CommandError('需要用 --events 指定事件');
      return ok(await topicsAssign(deps, id(rest[0], '话题 id'), events, note()));
    }
    case 'topics unassign':
      return ok(await topicsUnassign(deps, id(rest[0], '话题 id'), id(rest[1], '事件 id'), note()));
    case 'trends save': {
      if (!values.file) throw new CommandError('需要用 --file 指定 Markdown 文件');
      return ok(
        await trendsSave(
          deps,
          {
            topicId: id(rest[0], '话题 id'),
            weekStart: values.week ?? '',
            title: values.title ?? '',
            content: await readFile(values.file, 'utf8'),
          },
          note(),
        ),
      );
    }
    case 'items requeue-failed':
      return ok(
        await itemsRequeueFailed(deps, { apply: values.apply === true, note: values.note }),
      );
    case 'competitions list':
      return ok(await competitionsList(deps, values.all === true));
    case 'competitions check':
      return ok(await competitionsCheck(deps, values.url ?? '', values.name ?? ''));
    case 'competitions clues':
      return ok(
        await competitionsClues(
          deps,
          values.days ? id(values.days, '天数') : DEFAULTS.competitionClueDays,
        ),
      );
    case 'competitions save': {
      if (!values.file) throw new CommandError('需要用 --file 指定 JSON 文件');
      return ok(
        await competitionsSave(
          deps,
          await readFile(values.file, 'utf8'),
          note(),
          values.replace ? id(values.replace, '--replace 的比赛 id') : null,
        ),
      );
    }
    case 'competitions due':
      return ok(await competitionsDue(deps));
    case 'competitions hide':
      return ok(await competitionsHide(deps, id(rest[0], '比赛 id'), note()));
    case 'parts list':
      return ok(await partsList(deps, values.all === true));
    case 'parts show':
      return ok(await partsShow(deps, id(rest[0], '型号 id')));
    case 'parts add': {
      if (!values.file) throw new CommandError('需要用 --file 指定 JSON 文件');
      return ok(await partsAdd(deps, await readFile(values.file, 'utf8'), note()));
    }
    case 'parts retire':
      return ok(await partsRetire(deps, id(rest[0], '型号 id'), note()));
    case 'parts hide':
      return ok(await partsHide(deps, id(rest[0], '型号 id'), note()));
    case 'parts track':
      return ok(
        await partsTrack(deps, rest[0] ?? '', id(values.model, '--model 的型号 id'), note()),
      );
    case 'parts untrack':
      return ok(await partsUntrack(deps, id(rest[0], '商品 id'), note()));
    case 'parts search':
      return ok(
        await partsSearch(
          deps,
          rest.join(' '),
          values.model ? id(values.model, '--model 的型号 id') : null,
          values.note?.trim() || null,
        ),
      );
    case 'parts cancel':
      return ok(await partsCancel(deps, id(rest[0], '请求 id'), note()));
    case 'parts requests':
      return ok(
        await partsRequests(deps, values.days ? id(values.days, '天数') : DEFAULTS.partRequestDays),
      );
    case 'parts status':
      return ok(await partsStatus(deps));
    case 'parts clues':
      return ok(
        await partsClues(deps, values.days ? id(values.days, '天数') : DEFAULTS.partClueDays),
      );
    case 'web search':
      return ok(
        await webSearch(
          deps,
          rest.join(' '),
          values.count ? id(values.count, '结果数') : DEFAULTS.searchCount,
        ),
      );
    case 'web fetch':
      return ok(await webFetch(deps, rest[0] ?? ''));
    case 'agent run': {
      const task = AgentTask.safeParse({
        kind: rest[0],
        ...(rest[0] === 'repair_source' ? { slug: rest[1] } : {}),
        ...(rest[0] === 'write_trend' ? { topicId: Number(rest[1]), weekStart: values.week } : {}),
        ...(rest[0] === 'browse_pc_parts' && values.limit ? { limit: Number(values.limit) } : {}),
        ...(rest[0] === 'browse_pc_parts' && values.request
          ? { request: Number(values.request) }
          : {}),
        ...(values.clues ? { clues: resolve(values.clues) } : {}),
      });
      if (!task.success) {
        throw new CommandError(
          `任务写得不对，可选的任务和参数见 --help：\n${task.error.issues.map((issue) => `- ${issue.path.join('.') || '任务'}：${issue.message}`).join('\n')}`,
        );
      }
      const boss = await startQueue(databaseUrl, 'client', (error) => console.error(error));
      try {
        const queued = await enqueueAgentTask(boss, task.data);
        return ok(queued ? '已排队，agent-runner 空下来就跑' : '已经有一个同样的任务在排队');
      } finally {
        await boss.stop();
      }
    }
    case 'games eval-mentions':
      return ok(
        await gamesEvalMentions(
          deps.db,
          {
            labels: values.labels ? resolve(values.labels) : undefined,
            limit: values.limit ? id(values.limit, '条目数') : undefined,
            dump: values.dump ? resolve(values.dump) : undefined,
          },
          (line) => console.error(line),
        ),
      );
    case 'games rerun':
      return ok(
        await gamesRerun(
          deps.db,
          values.apply === true,
          (line) => console.error(line),
          values.ids ? values.ids.split(',').map((value) => id(value.trim(), '游戏 id')) : null,
        ),
      );
    case 'earnings backfill': {
      const days = values.days ? id(values.days, '天数') : DEFAULTS.backfillDays;
      const boss = await startQueue(databaseUrl, 'client', (error) => console.error(error));
      try {
        const queued = await enqueueEarningsBackfill(boss, days);
        return ok(
          queued
            ? `已排队：worker 会回看最近 ${days} 天各家公司披露的财报，进度看 worker 日志`
            : '已经有一次回补在排队或在跑',
        );
      } finally {
        await boss.stop();
      }
    }
    case 'llm login':
      return ok(await llmLogin((line) => console.error(line)));
    case 'demo sync': {
      const boss = await startQueue(databaseUrl, 'client', (error) => console.error(error));
      try {
        return await demoSync({ db: deps.db, boss, progress: (line) => console.error(line) });
      } finally {
        await boss.stop();
      }
    }
    default:
      return { output: USAGE, ok: values.help === true };
  }
}

const databaseUrl = requireEnv('DATABASE_URL');
const { db, close } = createDb(databaseUrl, { max: 2 });
const deps: CompetitionDeps = {
  db,
  web: process.env.WEB_TOOLS_BASE_URL
    ? createWebTools({ baseUrl: process.env.WEB_TOOLS_BASE_URL, apiKey: () => requireGatewayKey() })
    : null,
  read: async (url) => {
    const page = await extractPage(url, { rsshubBaseUrl: '', timeoutMs: 20_000 });
    return page && { title: page.title, content: page.markdown };
  },
  fetcher: (spec) =>
    fetchSource(spec, {
      rsshubBaseUrl: requireEnv('RSSHUB_BASE_URL'),
      wechatRssBaseUrl: process.env.WECHAT_RSS_BASE_URL || undefined,
      contactEmail: process.env.SEC_CONTACT_EMAIL || undefined,
      throttle: createHostThrottle(),
    }),
  runId: Number(process.env.SHEEPFOLD_AGENT_RUN_ID) || null,
  now: () => new Date(),
};

try {
  const { output, ok } = await run(deps);
  console.log(output);
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  if (!(error instanceof CommandError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await close();
}

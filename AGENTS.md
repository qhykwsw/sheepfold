# 电子羊圈

盯着 AI 和游戏两个行业的资讯雷达：从配置的信源汇聚一手信息，处理条目、聚合事件、算讨论度、生成每日简报，配上各专栏的数据；agent 负责修复信源和巡检事件。它在一台常驻的运行机上持续运行，以 MIT 许可证开源。

- 只对某一台机器成立的事实（主机名、地址、账号名、凭证放在哪）不写进仓库，放在各人自己的 `~/.config/sheepfold/AGENTS.local.md`；这个文件存在就先读。
- 仓库根目录有 `private/`（私有部分，是另一个私有仓库的检出，`.gitignore` 排除）时，先读 `private/AGENTS.md`：维护者的开发文档、运行机的运维和完整配置都在里面。
- 给使用者的说明是 `README.md`、`doc/deploy.md`、`doc/customize.md`。

## 结构

- `apps/worker`：日常处理流程，pg-boss 调度。入口 `src/main.ts` 只连库和队列，任务和定时按组注册在 `src/jobs/`。条目经取正文 → 分析与翻译 → 向量化（`src/pipeline.ts`），再归入事件、重算讨论度、生成每日简报（`src/events.ts`）、归入话题（`src/topics.ts`）；专栏各在自己的文件里。配了 `DEMO_DATABASE_URL` 时把展示用的数据推到演示库（`src/demo.ts`）。条目在某个阶段失败后留在原阶段等重新投递；条目自身的问题满 `MAX_ITEM_ATTEMPTS` 次标为失败，LLM 网关故障（`LlmGatewayError`）不计次数。
- `apps/web`：前台，Next.js。`apps/admin`：后台，Next.js，只监听 127.0.0.1。修改前先读 `node_modules/next/dist/docs/`，这个 Next.js 版本的 API 可能和训练数据不同。
- `apps/api`：匿名只读的 REST 接口（`/api/*`）和 MCP 服务（`POST /mcp`，Streamable HTTP，无状态），Fastify，按 IP 限流；两者共用 `src/queries.ts`，能力和前台板块对应，各专栏的查询和工具写在各自的文件里，经 `createMcpServer` 的 `extend` 注册。返回的前台链接用 domain 的 `paths.ts`。
- `apps/agent-runner`：在运行机上常驻（systemd 用户服务），用 DeepSeek Harness（dsh）执行 agent 任务。`src/cli.ts` 是运维命令行 `bin/sheepfold`，agent 只能通过它改动线上数据；各组命令按组分文件，共用的依赖和留痕在 `commands.ts`。每种任务的时限是 domain 的 `AGENT_TIMEOUT_MINUTES`，一次运行的配额在 `src/limits.ts`。每次运行用临时的 `DSH_HOME` 和一份覆盖配置（`src/dsh.ts`）；dsh 会读启动目录下的 `.env`，所以 agent 不在项目目录里跑：多数任务在一个空的临时目录里跑，提示词里的 `bin/sheepfold` 写绝对路径，修代码信源在 `.worktrees/` 里建 worktree。新加任务照这两种方式之一来，给 agent 用的环境变量不要以 `DSH_` 开头。
- `packages/domain`：领域类型与规则，其他包都从这里取类型。前台页面的地址在 `src/paths.ts`。
- `packages/sources`：按信源配置抓取并清洗条目；声明式配置表达不了的信源在 `src/adapters/` 写代码适配器；专栏数据的抓取在 `src/columns/`。
- `packages/db`：Drizzle schema、迁移和查询。改 `src/schema.ts` 后运行 `pnpm db:generate` 生成迁移，迁移文件一起提交。`src/seed.ts` 把配置同步进数据库：有 `private/config/` 时读它，没有时读 `config/`。
- `packages/queue`：队列名、任务载荷，以及定时任务的唯一来源 `SCHEDULES`（`src/schedules.ts`）：worker 和 agent-runner 按它注册、启动时撤掉这次没注册的旧定时，后台和前台写的更新周期也从它取（前台引 `@sheepfold/queue/schedules`，不带 pg-boss）。
- `packages/llm`：LLM 网关（任何 OpenAI 兼容接口）的客户端与提示词。模型取 `.env` 的 `LLM_CHAT_MODEL`、`LLM_EMBEDDING_MODEL`，默认值在 `gatewayModels`（向量的维度要和 `packages/db/src/schema.ts` 的 `EMBEDDING_DIMENSIONS` 一致）。密钥用 `readGatewayKey`/`requireGatewayKey` 取，每次调用都重新取；密钥不写进仓库、日志和命令行参数。和请求内容无关的失败由客户端换成 `LlmGatewayError` 抛出（`src/gateway.ts`）。模型输出的 JSON 一律用 `parseModelJson` 解析；要求输出中文 JSON 的提示词带上 `QUOTE_RULE`。联网搜索和读网页的客户端在 `src/web.ts`，只给 agent 经 `bin/sheepfold web search`、`web fetch` 使用。
- `packages/ui`：shadcn 组件源码和两边共用的主题、标识、切换组，前台与后台共用。
- `config/`：领域、关注对象与信源的配置样例，字段见 `packages/domain/src/config.ts`、`entity.ts`、`source.ts`；`major-studios.yaml` 是区分独立游戏和大厂游戏的名单。
- `private/`：TapTap 的抓取和配件行情的取价在里面。公开代码只经两个接缝用它：`apps/worker/src/private.ts`、`apps/agent-runner/src/private.ts`，各定接口、启动时按路径载入；它要用的公开代码也只从这两个文件取，不进包清单和锁文件。没有它时公开仓库照样能装、能构建、能过检查（CI 就是这样），只是没有 TapTap 的数据和配件价格。

## 约定

- **领域**：代码里不写死任何一个领域，领域的名称、说明、简报条数都从数据库的 `domains` 表读；专栏是代码实现的，它所属的领域写在 `COLUMN_DOMAINS`。
- **依赖**：版本统一写在 `pnpm-workspace.yaml` 的 catalog，包里写 `"catalog:"`。加新依赖前先确认仓库里没有同用途的库，`eslint.config.js` 的 `ONE_LIBRARY_PER_PURPOSE` 列出了已选定的库。
- **前端**：优先复用成熟库和 shadcn 组件，现有依赖能表达的组件和交互一律用现成的。组件通过 shadcn CLI 加到 `packages/ui`（在 `apps/admin` 下运行 `pnpm dlx shadcn@latest add <name>`），生成的源码保持原样。选型：shadcn/ui（radix-nova）、Lucide、Motion、react-resizable-panels、@dnd-kit/core、Zustand、Recharts、TanStack Table v8、React Hook Form + Zod、TanStack Query、Sonner、cmdk、date-fns、react-markdown + Tailwind Typography、next-themes。
- **设计语言**：前台和后台都是掌机风，只有浅色。主题、字体变量和工具类都在 `packages/ui/src/styles/globals.css`，两边直接引用，不各自覆盖。颜色只用这些变量，不写 Tailwind 调色板里的具体颜色：`brand`（明黄）是唯一的强调色，只做底色，上面的字和线用墨色；涨跌是 `rise`、`fall`（红涨绿跌）；`pop`（紫）只给焦点框和"新"；后台的状态色是 `ok`、`warn`，失败用 `destructive`；次要文字用 `muted-foreground`，更淡的元信息用 `subtle-foreground`。全部用无衬线，名次和大号数字用像素字（`pixel`），其余数字用 `tabular-nums`；卡片用 `frame-sm`、`frame`、`frame-lg`，能点的加 `press`，行内的标题链接悬停用 `hl`、整块的链接用 `link-ul`，网点用 `dither-*`，列表分隔用 `rule-dots`，切换组和开关用 `@sheepfold/ui/lib/keys`。标识是 `@sheepfold/ui/brand/pixel-sheep`。每个页面自己定宽度，布局只给到最宽的容器。前台的页头、分节标题、带标题栏的卡片、事件的信号行、讨论度条分别是 `apps/web/components` 下的 `PageHeader`、`SectionHeading`、`FrameCard`、`EventSignals`、`BuzzBar`，新页面直接用它们。后台的共用组件和用法见 `apps/admin/components/console/README.md`；后台表格里的纯数字用 `font-mono`，带中文单位的（如「12 分 45 秒」）不用。
- **文案**：前台只说"这是什么"，不用说明文字解释排序、入选和计算规则；规则写进接口说明。
- **时间**：前台显示的时刻一律经 `apps/web/lib/time.ts` 按北京时间格式化，不要直接用 date-fns 的 `format`，也不要依赖进程的时区：演示站的进程在 UTC。
- **信源**：优先用声明式配置（rss、rsshub、json、html），写代码适配器是最后手段。对外请求只带项目 User-Agent，不带任何个人信息。
- **查询**：drizzle 在单表查询的 select 列表里输出不带表名的列，写进相关子查询的外层列（如 `${agentRuns.id}`）会被认成子查询里的同名列。需要按外层行统计时，先聚合成子表再 `leftJoin`。
- **演示库**：推到演示库的表和列以 `apps/worker/src/demo.ts` 的 `SYNC_TABLES` 为准，推的表里不推的列写在各表的 `excluded`，整张不推的表列在 `LOCAL_ONLY_TABLES`；`apps/worker/test/demo.int.test.ts` 检查 schema 里每张表、每一列都写明了推不推。前台或接口要读新的表或列，就加进清单。清单里的表都要有 `updated_at` 列和 `set_updated_at` 触发器，新表在自己的迁移里照迁移 0015 建。演示库只能由同步任务写。
- **注释**：代码本身就是上下文，不写注释。只留两类：工具指令（`eslint-disable`、`@ts-expect-error` 这类），以及一行"为什么"，用在不写的话读代码的人会把正确的代码当 bug 改掉的地方（外部平台的约束、故意反直觉的写法）。不写编号、文档路径和来历。提示词、命令行帮助、MCP 描述是给人和模型读的字符串，照常写清楚。
- **常量**：可调的数（间隔、上限、时限、配额）只在代码常量里定一份。提示词、命令行帮助、MCP 工具描述用到就从常量插值，文档写常量名、不抄数。定时限、间隔、上限时先算一遍（数量 × 间隔 ≤ 时限，数量会涨的按一年后的规模算），能由别的常量算出来的写成表达式。
- **失败可见**：任务该干活却没干成（连不上依赖、被拦后还在开页、跑满时限被掐），就让任务失败或写进平台状态，进后台总览的状态带。
- **外部平台**：外部平台的行为（风控、限频、价格口径、能不能访问）写进文档、页面或接口说明之前，先做对照（程序开和人手开、换时段或换账号），写明条件和次数；只看过一次的写成「推测」。数据和预期明显对不上时先当 bug 查。接新平台先用一次性脚本跑通「程序打开、拿到正常数据」，再建表、写页面和 agent 任务。
- **测试**：单元测试放 `test/*.test.ts`；连数据库的集成测试放 `test/*.int.test.ts`，使用 `TEST_DATABASE_URL` 指向的真实 Postgres。停下、重试、计失败次数这类判断写成纯函数，测试覆盖四种情形：首次失败、重试成功、重试又失败、限流或网络这类临时错误；临时错误不计次，也不记成「今天试过」。
- **提交前**：依次运行 `pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm knip`、`pnpm test`，改了依赖再跑 `pnpm deps:check`，与 CI 保持一致（CI 另外跑一遍 `pnpm build`）。有 `private/` 时这些检查连它一起查。

## 本机开发

- 起 compose 里的 Postgres（`docker compose up -d postgres`，映射到 5433），`.env` 写 `DATABASE_URL`、`TEST_DATABASE_URL`（库里的 `sheepfold_test`）和一个占位的 `WEMP_SECRET_KEY`（compose 解析配置要用）。
- 前台 `pnpm --filter @sheepfold/web dev`（3000），后台 `pnpm --filter @sheepfold/admin dev`（3100）。后台的操作按钮会往本机库的队列里放任务，没有 worker 时没人执行。
- 另有一台机器在采集时，本机不要起 worker、RSSHub 和 we-mp-rss：两边同时抓会重复请求，X 和公众号的采集账号还有风控。

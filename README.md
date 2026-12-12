<img src="doc/images/header.png" alt="电子羊圈 · Sheepfold：像素羊标识" width="100%">

**盯着 AI 和游戏两个行业的资讯雷达。** 每天一份两个领域的简报，加上模型排行、独立游戏、财报、手游畅销榜这些专栏的数据，写东西时用 MCP 直接查。

[演示站](https://sheepfold.dpdns.org) · [接入 MCP](#写东西时直接查) · [English](README.en.md)

<img src="doc/images/home.webp" alt="首页：今天的简报和热点" width="100%">

每天早上出一份简报，AI 和游戏各一节，前一天的要事逐条点评；快讯是全部条目的时间流，热点按讨论度排。演示站是作者自己那一套的只读副本。

## AI

简报和快讯里的 AI 一节：模型和产品发布、研究进展、芯片与算力、政策与监管、融资和财报。信源是实验室的官方博客、研究者和产品负责人的 X、Hugging Face、arXiv、SEC 公告，以及中英文的科技媒体和公众号。

| 专栏     | 内容                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| 模型排行 | Artificial Analysis 的智能指数、价格和速度，LMArena 的盲测排名，文生图、视频、语音各榜 |
| 开源项目 | GitHub 上 AI 相关的仓库，按类别看谁涨星最快                                            |
| AI 比赛  | Kaggle、天池、Devpost 等平台上在办的比赛，加上 agent 联网收录的                        |
| 财报     | AI 公司最近一年的业绩，从公告原文里读出，每个数字都和原文核对过                        |

<img src="doc/images/models.webp" alt="专栏：模型排行" width="100%">

## 游戏

简报和快讯里的游戏一节：新作公布与发售、版本和运营、版号与产业政策、销量与市场、引擎与开发，还有游戏里的 AI。信源是平台和厂商的官方渠道、Steam、中英文游戏媒体、行业公众号、B 站和 Reddit。

| 专栏         | 内容                                                                   |
| ------------ | ---------------------------------------------------------------------- |
| 独立游戏     | 在刚开始走红时发现它：Steam 在线人数和关注数的增长、媒体报道、B 站播放 |
| 大厂游戏     | 大厂新作的在线人数和媒体热度                                           |
| 手游畅销榜   | App Store 中国区游戏畅销榜每天的名次和变化                             |
| 小游戏       | 微信、抖音小游戏的官方榜单                                             |
| 版号         | 国家新闻出版署每一批过审的游戏                                         |
| 喜加一       | Epic、Steam 等平台正在限时免费的游戏                                   |
| 财报         | 游戏公司最近一年的业绩，发布日期还没到的列在日历上                     |
| Steam 游戏库 | 整个 Steam 商店的游戏、价格、评测和变动，在 MCP 里查                   |

<img src="doc/images/indie.webp" alt="专栏：独立游戏" width="100%">

## 趋势和行情

事件归进长期存在的话题，AI 和游戏的话题并排画出每天的讨论度和涨跌，agent 每周写一篇趋势解读。配件行情跟踪显卡、CPU、内存、硬盘主力型号的价格，训练模型和打游戏的人都看得上。

<img src="doc/images/trends.webp" alt="趋势：AI 和游戏的话题雷达" width="100%">

## 怎么做到的

### 聚成事件，看讨论度

讲同一件事的条目聚成一个事件：谁最早报道、哪条是官方发布、有哪些信源在谈，一页看全。讨论度按事件算，看有多少不同的信源在报道，一家媒体发十篇也只算一次。

<img src="doc/images/event.webp" alt="事件页：时间线、首报和信源构成" width="100%">

### agent 守着信源

信源坏了，agent 自己排查，改配置或代码适配器，校验通过后合并、部署；它还每天巡检事件有没有并错、维护话题、收录 AI 比赛。agent 只能通过运维命令行改动数据，每次运行的汇报和改动都记在后台。

<img src="doc/images/agent.webp" alt="后台：Agent 记录" width="100%">

### 写东西时直接查

REST 接口和 MCP 都匿名只读，能力和前台的板块一一对应，MCP 另外能查整个 Steam 游戏库。演示站的地址可以直接接进任何支持 Streamable HTTP 的 MCP 客户端，比如 Claude Code：

```bash
claude mcp add --transport http sheepfold https://api.sheepfold.dpdns.org/mcp
```

REST 接口在 `https://api.sheepfold.dpdns.org/api/*`，按 IP 限流。

### 领域写在配置里

AI 和游戏是两个配置文件，不写死在代码里。关注对象写上账号（X、Hugging Face、SEC、港交所、巨潮、B 站、YouTube、公众号），信源就自动生成；想追别的行业，加一个领域文件就行，见[配置领域和信源](doc/customize.md)。

## 跑起来

需要一台常驻的 Linux 机器（Docker、Node.js 24、pnpm 12），加上一个 OpenAI 兼容的 LLM 接口，或者你自己的 ChatGPT 套餐。

```bash
git clone https://github.com/qhykwsw/sheepfold.git && cd sheepfold
cp .env.example .env   # 填上 LLM 接口和 WEMP_SECRET_KEY
echo '{"outbounds":[{"type":"direct","tag":"proxy"}]}' > docker/sing-box/outbound.json
pnpm install && pnpm infra:up && pnpm db:migrate && pnpm db:seed && pnpm app:up
```

打开 http://127.0.0.1:3000 是前台，http://127.0.0.1:3100 是后台。X、公众号、agent 这些要另配的功能见[部署](doc/deploy.md)。

## 文档

| 文档                               | 内容                                                           |
| ---------------------------------- | -------------------------------------------------------------- |
| [部署](doc/deploy.md)              | 准备、启动、更新，X、公众号、agent、抓取代理等可选功能         |
| [配置领域和信源](doc/customize.md) | 领域、关注对象、信源怎么写，同步规则                           |
| [AGENTS.md](AGENTS.md)             | 用 Claude Code、Codex 这类编程助手改代码时，给它看的结构和约定 |

技术栈：TypeScript · Node.js · Next.js · Fastify · PostgreSQL + pgvector · Drizzle · pg-boss · Tailwind CSS + shadcn/ui · Docker Compose · Codex（agent）。

## 许可

[MIT](LICENSE)

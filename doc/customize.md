# 配置领域和信源

领域、关注对象和信源都写在 [`config/`](../config/) 里，改完执行 `pnpm db:seed` 同步进数据库。仓库里的是一份小样例：AI 和游戏两个领域，各几个关注对象和信源，覆盖了每种账号和信源写法，照着加就行。

- `config/domains/<slug>.yaml`：一个文件是一个领域，文件名就是领域的 slug。领域不写死在代码里，加一个文件就多一个领域。
- `config/sources.yaml`：综合信源（热榜、综合媒体、X 时间线），不属于任何一个领域，条目逐条判断属于哪些领域。
- `config/major-studios.yaml`：大厂名单，独立游戏和大厂游戏两个专栏按它区分。

## 一个领域

```yaml
name: AI
order: 1
# 关注说明：交给模型判断条目是否属于这个领域
description: |
  人工智能的技术、产品与产业……
# 重要度标准：交给模型打重要度
importance: |
  - 90 以上：头部实验室发布旗舰模型……
  - 40 以下：营销软文、重复转载……
# 每日简报里这一节的条数上限，false 表示不进简报
brief:
  limit: 5
# 关注对象：账号按平台自动生成信源
entities:
  - slug: openai
    name: OpenAI
    kind: organization
    aliases: [OpenAI, ChatGPT]
    accounts:
      x: [OpenAI]
# 不是关注对象、但要关注的 X 账号
xAccounts:
  - handle: testingcatalog
    name: TestingCatalog
# 专属信源：条目直接属于这个领域
sources:
  - slug: openai-news
    name: OpenAI News
    type: official
    tier: S
    language: en
    intervalMinutes: 60
    config:
      kind: rss
      url: https://openai.com/news/rss.xml
```

## 关注对象

- `kind` 是 `organization` 或 `person`。组织的账号发的内容算官方发布。
- `aliases` 用来在综合信源的标题里认出它，名称本身也要写进来才会匹配。不要写常用词，否则无关的标题也会被认成它。
- `accounts` 支持这些平台：
  - `x`：汇进采集账号的关注名单，worker 每天自动关注。
  - `hf`、`bsky`、`youtube`、`bilibili`：各生成一个信源。
  - `sec`（CIK）、`hk`（港股代码）、`cn`（A 股代码和 orgId）：汇成这个领域的公告信源，同时让这家公司进财报专栏；美股公司另写 `us`（股票代码）才有"即将披露"的日期。`earningsSegment` 指定财报里单列哪个业务的收入。
  - `wechat`：公众号，写了 `feedId` 直接用，只写名称时 worker 自动搜索订阅。

## 信源

- `type`：`official`、`government`、`financial`、`report`、`open_source`、`research`、`media`、`social`、`kol`、`hotlist`。
- `tier`：`S`、`A`、`B`、`C`，事件进每日简报时按最高的信源级别加权。`type` 决定这个信源在讨论度里的权重。
- `config.kind`：`rss`、`rsshub`、`json`、`html`、`wechat`，样例里各有一个。前四种是声明式配置，写清地址和字段路径就行；声明式表达不了的信源才在 `packages/sources/src/adapters/` 写代码适配器（`kind: code`）。
- 同时属于多个领域的专属信源写 `domains`，模型只在这几个领域里选。

## 同步规则

- 某个信源的配置改了才追加一个新版本，不会覆盖 agent 修好的配置。
- 级别和启用状态只在新建信源时取配置里的值，之后以后台的调整为准。
- 从配置里删掉的领域和关注对象会被归档，加回来再同步就恢复。

完整字段见 `packages/domain/src/config.ts`、`entity.ts`、`source.ts`。

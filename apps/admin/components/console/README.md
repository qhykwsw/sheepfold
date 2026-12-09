# console：后台的共用组件

后台和前台一样是掌机风：浅灰底、粗描边白卡配实心黑影，明黄是唯一的强调色、只做底色，红涨绿跌，全部无衬线，大号数字用像素字。改页面时先在这里找现成的，不要在页面里另写一套颜色、圆角和阴影。总览页 `app/page.tsx` 是完整的用例。

## 取值在哪

| 要什么                                        | 去哪取                                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 颜色（底色、墨色、明黄、涨跌、状态色）        | `packages/ui/src/styles/globals.css` 的变量，写成 `bg-card`、`bg-brand`、`bg-wash`、`text-destructive`、`border-ok` 这类工具类 |
| 卡片、实心黑影、网点、虚线分隔、像素字        | 同一个文件里前后台共用的工具类：`frame`、`press`、`shadow-hard-sm`、`dither-*`、`rule-dots`、`pixel`、`link-ul`                |
| shadcn 组件（Button、Select、Sheet、Table……） | 只从 `@sheepfold/ui/components/*` 来；缺的在 `apps/admin` 下用 shadcn CLI 加，生成的源码不改                                   |
| 时刻、数字、耗时的写法                        | `lib/format.ts`，时刻一律北京时间，不用 date-fns 的 `format`                                                                   |
| 检查结论（正常、留意、要处理、查不到）        | `lib/tone.ts` 的 `Tone`，药丸颜色用 `pill.tsx` 的 `toneOf()`                                                                   |

颜色的硬规则：明黄 `brand` 只做底色（页头和卡片的标签、"当前""重要"的药丸、简报的进度格、悬停），上面的字和线一律墨色；当前的导航涂黑；选中的行、走势线下面垫浅黄 `wash`。失败、要处理用 `destructive`，要留意用 `warn`（深琥珀，能当文字），正常用 `ok`；涨用 `rise`、跌用 `fall`。领域不配色，走势线和图表的系列用墨色，不同领域用同一种墨的不同浓度（`chart.tsx` 的 `ink()`）。

数字：表格和列表里的纯数字、时刻用 `font-mono tabular-nums`；带中文单位的（"12 分 45 秒""3 款"）只用 `tabular-nums`，单位放在等宽字体外面，不然中文和空格会被撑开。头条数字（`StatTile`）和卡片里的液晶格（`bg-lcd`）用像素字 `pixel`。

## 组件

| 组件                                                              | 什么时候用                                                                                                                                           |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PageShell`（`page-shell.tsx`）                                   | 每个页面的最外层。`title` 加一行 `desc`，`actions` 放页头右边的按钮，`banner` 放页头上面（总览的状态带）。默认最宽 1560px                            |
| `CardGrid`（`page-shell.tsx`）                                    | 12 列的卡片网格，子元素先写手机上的列宽（`col-span-12`，数字卡片 `col-span-6`），再写 `md:`、`xl:` 的                                                |
| `Panel`（`panel.tsx`）                                            | 粗描边白卡（`frame`）。放图表、列表、字段；整张表格放进来时加 `flush` 去掉内边距，表格自己留边，再加 `overflow-hidden` 让圆角盖住表格                |
| `PanelHead` / `PanelLink`                                         | 卡片的标题行：`title`（明黄小标签）、`sub`（一行说明），`right` 放分段控件、图例或 `PanelLink`（"看全部"）                                           |
| `Fields` / `SubHead` / `Empty`                                    | 两列的字段表（详情面板的概况）、卡片里的小节标题、空状态的一行字（说清是空的、为什么）                                                               |
| `StatTile` / `TileSpark` / `TileSteps` / `DeltaPill` / `TileChip` | 数字卡片。`hero` 是总览的头条数字；`tone` 让数字本身变红或变琥珀色（失效数大于 0）；`TileSpark` 是右边的走势线，`DeltaPill` 是比昨天的涨跌           |
| `StatusBand`（`status-band.tsx`）                                 | 一行说清"正常不正常"的状态带。数据来自 `lib/checks.ts`；全部正常只占一行，有问题整条变红并列出问题，每条点进去是处理的地方                           |
| `Notice`（`notice.tsx`）                                          | 某一页自己的问题，在这一页提示一行（配件行情页、登录页上的平台停采）。跨页面的问题不放这里，进状态带和导航红点                                       |
| `Pill` / `Dot`（`pill.tsx`）                                      | 药丸标签和色点。`tone`：默认灰、`ok`、`warn`、`bad`（只给好坏用）、`brand`（"当前"）、`outline`（中性的分类，如领域、比赛类别）                      |
| `Segmented`（`segmented.tsx`）                                    | 分段控件：2–4 个互斥选项（时间范围、抓取结果）。底下是 shadcn 的 ToggleGroup，样子是前台的一排按键。选项多了用 Select                                |
| `StatusGrid` / `StatusGridLegend`（`status-grid.tsx`）            | "任务 × 日期"的状态格子图（Agent 记录）。一格是那天最后一次运行，带 `href` 的格子能点；手机上只显示最近 7 天                                         |
| `DayStrip`（`day-strip.tsx`）                                     | 近几天每天一格的像素条，放在卡片角上（专栏状态）。比格子图小，不能点                                                                                 |
| `DetailSheet` / `DetailSkeleton`（`detail-sheet.tsx`）            | 列表页右侧滑出的详情面板（信源、Agent 记录）。选中的是哪个写在网址的查询参数里，内容由页面在服务端按参数取好传进来；取得慢的包一层 `Suspense` 配骨架 |
| `Pager`（`pager.tsx`）                                            | 表格底下的总数和翻页                                                                                                                                 |
| `Sparkline`（`sparkline.tsx`）                                    | 小走势线，只表示走势；最后一天还没过完，画成虚线                                                                                                     |
| `Nav`（`nav.tsx`）                                                | 外壳的导航：桌面是左边的窄图标侧栏（悬停出名字），手机是顶部横条。红点从 `/api/nav` 取，换页面、切回标签页、每分钟各取一次                           |

筛选条件都写进网址：只在浏览器里筛的（信源页的搜索、状态、类型）用 `window.history.replaceState` 改网址，不经服务端；要服务端重新查的（抓取记录、Agent 记录）用 `router.push`。

## 图表（`chart.tsx`）

- 图表用 recharts，坐标轴、网格、提示框直接展开 `X_AXIS_PROPS`、`Y_AXIS_PROPS`、`GRID_PROPS`、`TOOLTIP_PROPS`；`ResponsiveContainer` 给 `initialDimension={CHART_INITIAL_SIZE}`。
- 横轴是日期时用 `dayTick(today)`（今天写"今天"），提示框标题用 `dayTitle()`。
- 每张图都要有悬停提示（`ChartTooltip` 加 `TipRow`），柱状图的光标用 `BandCursor`。
- 坐标轴和提示框的文字用墨色，系列色只出现在图形和色点上：数量用 `ink()`，失败用 `var(--destructive)`。网格只画横线，不用双纵轴。
- 现成的几张图在 `components/charts.tsx`（每天收录、每天处理量、每天抓取）。

## 手机宽度

小于 768px 时导航变顶部横条，卡片单列（数字卡片两列，走势线和刻度放到数字下面）。表格在手机上换成列表（`max-md:hidden` 的表格加 `md:hidden` 的列表）。新页面要在 390 宽下看一眼：不能有横向滚动，图表不能溢出。

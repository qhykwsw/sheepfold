# 部署

## 准备

- 一台常驻的 Linux 机器，装好 Docker（带 Compose）、Node.js 24 以上和 pnpm 12。
- 一个 OpenAI 兼容的 LLM 接口：一个对话模型，一个输出 1024 维向量的向量模型。没有密钥也能跑，但条目只做正文提取，没有分析、翻译、事件和简报。

## 启动

```bash
git clone https://github.com/qhykwsw/sheepfold.git && cd sheepfold
cp .env.example .env
```

在 `.env` 里填必填的 `WEMP_SECRET_KEY`（`openssl rand -hex 32` 生成），再选一种对话模型的接法：填 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_CHAT_MODEL` 用任何 OpenAI 兼容的接口，或者用自己的 ChatGPT 套餐额度，见下面的「ChatGPT 套餐额度」。向量模型跑在本机，约占 2.5 GB 内存，第一次启动时下载。其余变量的用途写在 `.env.example` 的注释里。

抓取代理的出站配置不进仓库，要自己放一份。没有代理节点时写一个直连的出站：

```bash
echo '{"outbounds":[{"type":"direct","tag":"proxy"}]}' > docker/sing-box/outbound.json
```

然后启动：

```bash
pnpm install
pnpm infra:up     # Postgres、RSSHub、we-mp-rss、微信读书续期、抓取代理
pnpm db:migrate
pnpm db:seed      # 把 config/ 里的领域、关注对象和信源同步进数据库
pnpm app:up       # 常驻运行 worker、前台、后台和接口
```

- 前台：http://127.0.0.1:3000
- 后台：http://127.0.0.1:3100
- REST 接口和 MCP：http://127.0.0.1:3200/api 、http://127.0.0.1:3200/mcp

所有端口只绑 127.0.0.1。后台没有登录，不要直接暴露到公网；本地数据库的口令是开发用的默认值，数据库要对外时先换掉。

更新到最新代码：在仓库目录执行 `scripts/update.sh`，它会拉代码、装依赖、迁移数据库、重建常驻应用、同步配置，agent-runner 的代码变了才重启它。

## 可选功能

| 功能                | 要做的事                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| X 信源              | 见下面的「X」                                                                                                                     |
| 公众号              | 见下面的「公众号」                                                                                                                |
| SEC 公告和美股财报  | 填 `SEC_CONTACT_EMAIL`。SEC 要求在 User-Agent 里声明联系邮箱，它只会发给 sec.gov                                                  |
| Artificial Analysis | 填 `ARTIFICIAL_ANALYSIS_API_KEY`，留空则模型排行只有 LMArena。展示或转引这部分数据要注明出处并链接 https://artificialanalysis.ai/ |
| 开源项目            | 填 `GITHUB_TOKEN`（只勾公开仓库只读的细粒度令牌），留空则开源项目专栏不更新                                                       |
| 游戏封面图          | 填 `RAWG_API_KEY`，没有 Steam 头图的游戏到 RAWG 找封面                                                                            |
| agent               | 见下面的「agent」                                                                                                                 |
| 抓取代理            | 见下面的「抓取代理」                                                                                                              |

开源的部分不含配件行情的取价、TapTap 的小游戏榜和手游收入的估算：配件行情只有型号没有价格，小游戏只有微信、抖音的榜单，手游收入榜只有 App Store 的畅销榜名次。

## X

- 用一个采集账号登录 x.com，把 Cookie 里的 `auth_token` 填进 `TWITTER_AUTH_TOKEN`，再执行 `docker compose up -d rsshub` 和 `pnpm app:up`。
- 关注名单来自配置：关注对象的 `x` 账号加上 `xAccounts`。worker 每天自动关注新加的账号，每天有上限、出错即停，进度和上次失败的原因在后台的登录页。

## 公众号

公众号经 we-mp-rss 转成 RSS，文章走它的微信读书通道。

- 打开 we-mp-rss（http://127.0.0.1:8001 ），改掉默认密码并填进 `WEMP_ADMIN_PASSWORD`。
- 登录：在「微信读书管理」点「扫码授权」（不是「公众号授权」）。二维码约 55 秒作废，界面不会提示，出码后尽快扫码并在手机上点「登录」。
- `weread-renewal` 容器每小时续期凭证。凭证还能不能用以后台的提醒为准：失效时后台总览的状态带和导航里的「登录」会提醒，处理步骤在登录页。we-mp-rss 页面上的「测试连接」读的是书架，凭证照样能采集时也会报失效。
- 关注对象写了公众号名称、没写 `feedId` 时，worker 每天按名称搜索并订阅，订阅成功后自动生成信源。公众平台的搜索会限频，新增公众号时放慢节奏。
- 要暂停公众号采集，在 `.env` 设 `WECHAT_REFRESH_PAUSED_UNTIL`（如 `2026-12-31T00:00:00+08:00`）并执行 `pnpm app:up`。

## ChatGPT 套餐额度

对话模型可以用自己 ChatGPT 套餐的额度，走 OpenAI 官方的 [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)，和 Codex 共用一份额度。

1. 在 `.env` 里把 `LLM_KEY_DIR` 设成一个只有自己能读的目录，`LLM_CHATGPT_FILE` 设成这个目录里的 `chatgpt.json`，都写绝对路径。
2. 运行 `bin/sheepfold llm login`，在浏览器里打开它给的地址，允许使用套餐额度。授权后浏览器回到运行命令那台机器的 1455 端口；在别的机器上开浏览器时，先在那台机器上 `ssh -L 1455:127.0.0.1:1455 <运行机>`。
3. `pnpm app:up`。

令牌每小时自动刷新，30 天没刷新过就要重新登录。额度用完时条目停在原地，重置后接着处理；给它设每周上限在 ChatGPT 的 Settings → Usage。

## agent

修失效的信源、巡检事件、维护话题、写趋势解读、收录 AI 比赛都由 agent 完成，它在宿主机上作为 systemd 用户服务运行，用 Codex CLI 执行任务，联网搜索也用它自带的。

1. 装好 zsh 和 Codex CLI，运行 `codex login`。agent 和你自己开的 Codex 共用一份额度；各任务用哪个模型在 `apps/agent-runner/src/models.ts`。
2. `loginctl enable-linger`，然后 `pnpm agent:install`。之后 `pnpm agent:restart` 重启，`pnpm agent:logs` 看日志。

agent 只能通过运维命令行 `bin/sheepfold` 改动数据，每次运行的汇报和改动都在后台的 Agent 记录里。手动跑一次：`bin/sheepfold agent run <任务>`，任务名见 `bin/sheepfold --help`。修代码信源时，agent 在 `.worktrees/` 里改代码，校验通过后合并、推送主分支并重建 worker，所以运行机要有推送权限。

## 抓取代理

- 直连不通的少数站点经 compose 里的 `proxy` 服务（sing-box）转给你自备的代理节点，名单在 `docker/sing-box/config.json` 的路由规则里，其余一律直连。
- 按 `docker/sing-box/outbound.example.json` 写好 `docker/sing-box/outbound.json`（权限 600，不要提交），`.env` 设 `SHEEPFOLD_HTTP_PROXY=http://proxy:2080`；宿主机上的 agent-runner 和 `bin/sheepfold` 用 `HTTP_PROXY`、`HTTPS_PROXY=http://127.0.0.1:2080`。
- 新信源直连被拦（403、超时）时，把域名加进名单，再 `docker compose restart proxy`。经节点的流量可能按量计费，名单只放必须的域名。
- 运行机在国内、海外站点大多直连不通时反过来配：默认走节点、国内直连。在 `outbound.json` 里和 `outbounds` 并列加一段 `route`，规则集文件（[geosite-cn](https://github.com/SagerNet/sing-geosite/tree/rule-set)、[geoip-cn](https://github.com/SagerNet/sing-geoip/tree/rule-set)）放进 `docker/sing-box/`：

  ```json
  "route": {
    "rule_set": [
      { "type": "local", "tag": "geosite-cn", "path": "/etc/sing-box/geosite-cn.srs" },
      { "type": "local", "tag": "geoip-cn", "path": "/etc/sing-box/geoip-cn.srs" }
    ],
    "rules": [
      { "rule_set": "geosite-cn", "outbound": "direct" },
      { "ip_is_private": true, "outbound": "direct" },
      { "rule_set": "geoip-cn", "outbound": "direct" },
      { "network": ["tcp", "udp"], "outbound": "proxy" }
    ]
  }
  ```

## 在别的设备上看

`scripts/tailnet-access.sh enable` 经 Tailscale Serve 把前台、后台、接口和 we-mp-rss 只开放给你自己的 tailnet。`.env` 的 `SITE_URL`（接口和 MCP 返回的链接用）、`WECHAT_RSS_PUBLIC_URL`（后台登录页里 we-mp-rss 的链接）填别的设备能访问到的地址。

## 开发机和运行机分开

在开发机上改代码、运行机上常驻服务时，在开发机的 `.env` 里写 `SHEEPFOLD_HOST=<运行机的 SSH 主机名>`（仓库不在运行机的 `~/code/sheepfold` 时再写 `SHEEPFOLD_DIR`）。推送后执行 `pnpm deploy`，它经 SSH 在运行机上执行 `scripts/update.sh`。

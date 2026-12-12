<img src="doc/images/header.png" alt="Sheepfold · 电子羊圈: the pixel-sheep mark" width="100%">

**A news radar for the AI and games industries.** A daily brief covering both, plus data columns such as model leaderboards, breakout indie games, earnings and the mobile top-grossing chart, all queryable over MCP while you write.

[Live demo](https://sheepfold.dpdns.org) · [Connect over MCP](#query-it-while-you-write) · [中文](README.md)

<img src="doc/images/home.webp" alt="Home: today's brief and the hot list" width="100%">

Every morning there is a brief with one section for AI and one for games, with commentary on each of the previous day's key events. The feed is the stream of every item; the hot list ranks events by how widely they are discussed. The interface is Chinese only. The demo is a read-only copy of the author's own instance.

## AI

The AI section of the brief and the feed covers model and product releases, research, chips and compute, policy and regulation, funding and earnings. Sources include lab blogs, researchers and product leads on X, Hugging Face, arXiv, SEC filings, and Chinese and English tech media.

| Column          | What it shows                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Model rankings  | Artificial Analysis intelligence index, price and speed; LMArena blind-test rankings; image, video and speech leaderboards |
| Open source     | AI repositories on GitHub, by category, ranked by how fast they gain stars                                                 |
| AI competitions | Open competitions on Kaggle, Tianchi, Devpost and other platforms, plus ones an agent finds on the web                     |
| Earnings        | The last year of results for AI companies, read from the filings, with every number checked against the source             |

<img src="doc/images/models.webp" alt="Column: model rankings" width="100%">

## Games

The games section covers announcements and launches, updates and live operations, China's game licensing and policy, sales and market data, engines and development, and AI in games. Sources include platform and publisher channels, Steam, Chinese and English games media, industry WeChat accounts, Bilibili and Reddit.

| Column              | What it shows                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| Indie games         | Catch them as they start to break out: Steam players and followers, media coverage, Bilibili views |
| Major games         | Concurrent players and media attention for new games from major studios                            |
| Mobile top grossing | Daily ranks and movement on the App Store China top-grossing games chart                           |
| Mini games          | Official WeChat and Douyin mini-game charts                                                        |
| Game licenses       | Each batch of games approved by China's National Press and Publication Administration              |
| Freebies            | Games currently free for a limited time on Epic, Steam and other stores                            |
| Earnings            | The last year of results for game companies, with upcoming report dates on a calendar              |
| Steam catalog       | Every game in the Steam store with prices, reviews and changes, queryable over MCP                 |

<img src="doc/images/indie.webp" alt="Column: indie games" width="100%">

## Trends and prices

Events are filed under long-lived topics. AI and games topics sit side by side with their daily discussion scores and changes, and an agent writes a trend analysis every week. The PC parts column tracks prices of mainstream GPUs, CPUs, memory and drives, which matter to people who train models and people who play games alike.

<img src="doc/images/trends.webp" alt="Trends: the AI and games topic radar" width="100%">

## How it works

### Events and discussion scores

Items about the same story are clustered into one event: who reported first, which item is the official release, and which sources are covering it, all on one page. The discussion score is computed per event from how many distinct sources report it, so ten articles from one outlet count once.

<img src="doc/images/event.webp" alt="Event page: timeline, first report and source mix" width="100%">

### An agent looks after the sources

When a source breaks, an agent investigates, fixes its config or code adapter, and merges and deploys the fix once it passes validation. It also reviews events for wrong merges, maintains topics and collects AI competitions every day. The agent can only change data through the ops CLI, and every run's report and changes are recorded in the admin console.

<img src="doc/images/agent.webp" alt="Admin console: agent runs" width="100%">

### Query it while you write

The REST API and MCP server are anonymous and read-only, and mirror the sections of the site; MCP can also search the whole Steam catalog. Point any MCP client that supports Streamable HTTP at the demo, for example Claude Code:

```bash
claude mcp add --transport http sheepfold https://api.sheepfold.dpdns.org/mcp
```

The REST API is at `https://api.sheepfold.dpdns.org/api/*`, rate-limited per IP.

### Domains live in config

AI and games are two config files, not code. List an entity's accounts (X, Hugging Face, SEC, HKEX, CNINFO, Bilibili, YouTube, WeChat) and its sources are generated for you; to follow another industry, add a domain file. See [configuring domains and sources](doc/customize.md) (in Chinese).

## Run it

You need an always-on Linux machine (Docker, Node.js 24, pnpm 12) plus either an OpenAI-compatible LLM API or your own ChatGPT plan.

```bash
git clone https://github.com/qhykwsw/sheepfold.git && cd sheepfold
cp .env.example .env   # fill in the LLM API and WEMP_SECRET_KEY
echo '{"outbounds":[{"type":"direct","tag":"proxy"}]}' > docker/sing-box/outbound.json
pnpm install && pnpm infra:up && pnpm db:migrate && pnpm db:seed && pnpm app:up
```

The site is at http://127.0.0.1:3000 and the admin console at http://127.0.0.1:3100. Optional features such as X, WeChat accounts and the agent are covered in the [deployment guide](doc/deploy.md) (in Chinese).

## Docs

| Doc                                                 | Contents                                                                      |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Deployment](doc/deploy.md)                         | Setup, startup, updates, and optional features: X, WeChat, agent, fetch proxy |
| [Configuring domains and sources](doc/customize.md) | How to write domains, entities and sources, and how syncing works             |
| [AGENTS.md](AGENTS.md)                              | Structure and conventions for coding agents such as Claude Code and Codex     |

The docs are in Chinese. Stack: TypeScript · Node.js · Next.js · Fastify · PostgreSQL + pgvector · Drizzle · pg-boss · Tailwind CSS + shadcn/ui · Docker Compose · Codex (agent).

## License

[MIT](LICENSE)

import {
  ExtractedEarnings,
  OSS_CATEGORIES,
  OSS_CATEGORY_HINTS,
  OSS_CATEGORY_LABELS,
  type OssCategory,
  gameNameKey,
  GAME_TYPES,
  GameMention,
  type GameJudgement,
  ItemAnalysis,
  topicText,
} from '@sheepfold/domain';
import OpenAI from 'openai';
import { z } from 'zod';
import { asGatewayError, LlmGatewayError } from './gateway';
import { parseModelJson } from './json';
import {
  analyzeSystemPrompt,
  analyzeUserPrompt,
  BRIEF_SYSTEM,
  briefUserPrompt,
  type BriefPrevious,
  CLASSIFY_TOPICS_SYSTEM,
  EARNINGS_SYSTEM,
  earningsUserPrompt,
  FILTER_TOPIC_EVENTS_SYSTEM,
  gameBlurbSystem,
  gameBlurbUserPrompt,
  type GameReportText,
  JUDGE_GAME_SYSTEM,
  judgeGameUserPrompt,
  MAIN_GAMES_SYSTEM,
  mainGamesUserPrompt,
  gameMatchSystem,
  gameMatchUserPrompt,
  type GameMatchTarget,
  JUDGE_EVENT_SYSTEM,
  judgeEventUserPrompt,
  numbered,
  ossSystemPrompt,
  ossUserPrompt,
  TRANSLATE_SYSTEM,
  type PromptDomain,
} from './prompts';

// 向量模型的输出维度要和 packages/db 的 EMBEDDING_DIMENSIONS 一致
export function gatewayModels(env: Record<string, string | undefined> = process.env) {
  return {
    chatModel: env.LLM_CHAT_MODEL || 'deepseek-flash',
    embeddingModel: env.LLM_EMBEDDING_MODEL || 'text-embedding-v4',
  };
}

export interface LlmConfig {
  baseURL: string;
  apiKey: string | (() => Promise<string>);
  chatModel: string;
  embeddingModel: string;
  onCall?: (call: LlmCallRecord) => void | Promise<void>;
}

export interface LlmCallRecord {
  purpose:
    'analyze' | 'translate' | 'embed' | 'cluster' | 'brief' | 'topic' | 'game' | 'earnings' | 'oss';
  model: string;
  itemId: number | null;
  status: 'succeeded' | 'failed';
  promptTokens: number | null;
  completionTokens: number | null;
  durationMs: number;
  error: string | null;
}

export const ANALYZE_MAX_CHARS = 6_000;
const TRANSLATE_CHUNK_CHARS = 5_000;

// 网关上的 DeepSeek 默认会先思考；摘要和翻译用不着，关掉能快约 3 倍
const NO_THINKING = { thinking: { type: 'disabled' } };

const AnalysisJson = z.object({
  language: z.string(),
  title_zh: z.string(),
  summary_zh: z.string(),
  key_points: z.array(z.string()).default([]),
  domains: z.array(z.string()).default([]),
  importance: z.coerce.number(),
  importance_reason: z.string().default(''),
  // 逐个校验：个别格式不对的游戏丢掉，不让整条分析失败
  games: z.array(z.unknown()).default([]),
});

const GameJson = z.object({
  name: z.string(),
  name_zh: z.string().nullish(),
  steam_appid: z.unknown().optional(),
  main: z.unknown().optional(),
});

const MAX_ITEM_GAMES = 8;

function mainFlag(value: unknown): boolean | null {
  if (value === true || value === 'true' || value === 1) return true;
  if (value === false || value === 'false' || value === 0) return false;
  return null;
}

function steamAppId(value: unknown): number | null {
  const id = Number(value);
  return value !== null && value !== '' && Number.isInteger(id) && id > 0 ? id : null;
}

const NameList = z
  .array(z.unknown())
  .default([])
  .transform((names) =>
    [
      ...new Set(
        names.flatMap((name) => (typeof name === 'string' && name.trim() ? [name.trim()] : [])),
      ),
    ].slice(0, 6),
  );

const JudgeGameJson = z.object({
  developers: NameList,
  publishers: NameList,
  // 写成别的的当作游戏，宁可让它参与评估
  type: z
    .unknown()
    .optional()
    .transform((type) => GAME_TYPES.find((t) => t === type) ?? 'game'),
  idle: z.boolean().default(false),
  released: z
    .unknown()
    .optional()
    .transform((value) =>
      typeof value === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value.trim())
        ? value.trim()
        : null,
    ),
  reason: z.string().default(''),
});

const MainGamesJson = z.object({ main: z.array(z.coerce.number().int()).default([]) });

const OssJson = z.object({
  projects: z.array(
    z.object({
      id: z.number().int(),
      category: z.string().nullish(),
      descriptionZh: z.string().default(''),
    }),
  ),
});

const BlurbJson = z.object({ blurb: z.string() });

export interface GameText {
  name: string;
  nameZh: string | null;
  steam: {
    developers: readonly string[];
    publishers: readonly string[];
    genres: readonly string[];
    description: string | null;
  } | null;
  reports: readonly GameReportText[];
}

export interface GameMatchCandidate {
  name: string;
  developers: readonly string[];
  publishers: readonly string[];
  release: string | null;
  description: string | null;
}

const JudgeJson = z.object({ match: z.coerce.number().int() });

const TopicsJson = z.object({ topics: z.array(z.coerce.number().int()).default([]) });
const EventsJson = z.object({ events: z.array(z.coerce.number().int()).default([]) });

export interface TopicText {
  name: string;
  description: string;
}

export function pickIndexes(numbers: readonly number[], count: number, max = count): number[] {
  const picked = [...new Set(numbers.map((n) => n - 1))].filter((i) => i >= 0 && i < count);
  return picked.slice(0, max);
}

const BriefJson = z.object({
  intro: z.string(),
  sections: z.array(
    z.object({
      domain: z.string(),
      entries: z.array(z.object({ id: z.coerce.number().int(), comment: z.string() })),
    }),
  ),
});

export interface EventText {
  title: string;
  summary: string | null;
}

export interface BriefCandidate extends EventText {
  sourceCount: number;
}

export interface BriefSection {
  slug: string;
  name: string;
  limit: number;
  candidates: readonly number[];
}

export interface BriefDraft {
  intro: string;
  entries: { domain: string; index: number; comment: string }[];
}

export interface AnalyzeInput {
  itemId: number;
  sourceName: string;
  sourceType: string;
  publishedAt: Date | null;
  title: string;
  text: string;
  domains: readonly PromptDomain[];
  author?: string | undefined;
  mentioned?: readonly string[] | undefined;
  knownGames?: readonly { name: string; nameZh: string | null }[] | undefined;
}

export type Llm = ReturnType<typeof createLlm>;

export function createLlm(config: LlmConfig) {
  const { apiKey } = config;
  const client = new OpenAI({
    baseURL: config.baseURL,
    // 取不到密钥也是网关故障，和这次请求的内容无关
    apiKey:
      typeof apiKey === 'string'
        ? apiKey
        : () =>
            apiKey().catch((error: unknown) => {
              throw new LlmGatewayError(error instanceof Error ? error.message : String(error), {
                cause: error,
              });
            }),
    timeout: 120_000,
    maxRetries: 2,
  });

  async function track<T>(
    purpose: LlmCallRecord['purpose'],
    model: string,
    itemId: number | null,
    run: () => Promise<{
      value: T;
      usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
    }>,
  ): Promise<T> {
    const started = Date.now();
    try {
      const { value, usage } = await run();
      await config.onCall?.({
        purpose,
        model,
        itemId,
        status: 'succeeded',
        promptTokens: usage?.prompt_tokens ?? null,
        completionTokens: usage?.completion_tokens ?? null,
        durationMs: Date.now() - started,
        error: null,
      });
      return value;
    } catch (error) {
      const failure = asGatewayError(error) ?? error;
      await config.onCall?.({
        purpose,
        model,
        itemId,
        status: 'failed',
        promptTokens: null,
        completionTokens: null,
        durationMs: Date.now() - started,
        error: failure instanceof Error ? failure.message.slice(0, 1000) : String(failure),
      });
      throw failure;
    }
  }

  async function chat(messages: OpenAI.ChatCompletionMessageParam[], json: boolean) {
    // thinking 是网关透传给 DeepSeek 的扩展参数，SDK 类型里没有
    const response = await client.chat.completions.create({
      model: config.chatModel,
      messages,
      ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      ...(NO_THINKING as object),
    });
    return { value: response.choices[0]?.message.content ?? '', usage: response.usage };
  }

  return {
    chatModel: config.chatModel,

    analyzeItem(input: AnalyzeInput): Promise<ItemAnalysis> {
      return track('analyze', config.chatModel, input.itemId, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: analyzeSystemPrompt(input.domains) },
            {
              role: 'user',
              content: analyzeUserPrompt({
                ...input,
                text: input.text.slice(0, ANALYZE_MAX_CHARS),
              }),
            },
          ],
          true,
        );
        return {
          value: parseAnalysis(
            value,
            input.domains.map((d) => d.slug),
          ),
          usage,
        };
      });
    },

    async translateMarkdown(
      itemId: number,
      markdown: string,
      knownGames: readonly { name: string; nameZh: string | null }[] = [],
    ): Promise<string> {
      const named = knownGames.filter((g) => g.nameZh);
      const system = named.length
        ? `${TRANSLATE_SYSTEM}\n已知游戏的标准译名（照此写，不要另译）：${named.map((g) => `${g.name} → 《${g.nameZh}》`).join('；')}`
        : TRANSLATE_SYSTEM;
      const parts: string[] = [];
      for (const chunk of chunkByParagraph(markdown, TRANSLATE_CHUNK_CHARS)) {
        parts.push(
          await track('translate', config.chatModel, itemId, () =>
            chat(
              [
                { role: 'system', content: system },
                { role: 'user', content: chunk },
              ],
              false,
            ),
          ),
        );
      }
      return parts.join('\n\n').trim();
    },

    judgeSameEvent(
      itemId: number,
      item: EventText,
      candidates: readonly EventText[],
    ): Promise<number | null> {
      return track('cluster', config.chatModel, itemId, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: JUDGE_EVENT_SYSTEM },
            { role: 'user', content: judgeEventUserPrompt({ item, candidates }) },
          ],
          true,
        );
        return { value: parseJudgement(value, candidates.length), usage };
      });
    },

    writeBrief(
      day: string,
      candidates: readonly BriefCandidate[],
      sections: readonly BriefSection[],
      options: { scope?: string; previous?: BriefPrevious } = {},
    ): Promise<BriefDraft> {
      return track('brief', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: BRIEF_SYSTEM },
            {
              role: 'user',
              content: briefUserPrompt(day, candidates, sections, options.scope, options.previous),
            },
          ],
          true,
        );
        return { value: parseBrief(value, sections), usage };
      });
    },

    classifyEventTopics(
      event: EventText,
      candidates: readonly TopicText[],
      max: number,
    ): Promise<number[]> {
      return track('topic', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: CLASSIFY_TOPICS_SYSTEM.replace('{max}', String(max)) },
            {
              role: 'user',
              content: `事件：${event.title}\n${event.summary ?? ''}\n\n候选话题：\n${numbered(candidates.map(topicText))}`,
            },
          ],
          true,
        );
        const { topics } = TopicsJson.parse(parseModelJson(value));
        return { value: pickIndexes(topics, candidates.length, max), usage };
      });
    },

    filterTopicEvents(topic: TopicText, events: readonly EventText[]): Promise<number[]> {
      return track('topic', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: FILTER_TOPIC_EVENTS_SYSTEM },
            {
              role: 'user',
              content: `话题：${topicText(topic)}\n\n事件：\n${numbered(events.map((e) => `${e.title}｜${e.summary ?? ''}`))}`,
            },
          ],
          true,
        );
        const parsed = EventsJson.parse(parseModelJson(value));
        return { value: pickIndexes(parsed.events, events.length), usage };
      });
    },

    judgeGame(game: GameText): Promise<GameJudgement> {
      return track('game', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: JUDGE_GAME_SYSTEM },
            { role: 'user', content: judgeGameUserPrompt(game) },
          ],
          true,
        );
        const parsed = JudgeGameJson.parse(parseModelJson(value));
        return { value: { ...parsed, reason: parsed.reason.trim() }, usage };
      });
    },

    writeGameBlurb(game: {
      column: string;
      name: string;
      nameZh: string | null;
      description: string | null;
      status: string;
      signals: readonly string[];
      reports: readonly GameReportText[];
    }): Promise<string> {
      return track('game', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: gameBlurbSystem(game.column) },
            { role: 'user', content: gameBlurbUserPrompt(game) },
          ],
          true,
        );
        const blurb = BlurbJson.parse(parseModelJson(value)).blurb.trim();
        if (!blurb) throw new Error('上榜原因为空');
        return { value: blurb, usage };
      });
    },

    pickMainGames(
      itemId: number,
      input: {
        title: string;
        summary: string | null;
        games: readonly { name: string; nameZh: string | null }[];
      },
    ): Promise<number[]> {
      return track('game', config.chatModel, itemId, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: MAIN_GAMES_SYSTEM },
            { role: 'user', content: mainGamesUserPrompt(input) },
          ],
          true,
        );
        const { main } = MainGamesJson.parse(parseModelJson(value));
        return { value: pickIndexes(main, input.games.length), usage };
      });
    },

    matchGameEntry(input: {
      target: GameMatchTarget;
      name: string;
      nameZh: string | null;
      aliases: readonly string[];
      reports: readonly GameReportText[];
      candidates: readonly GameMatchCandidate[];
    }): Promise<number | null> {
      return track('game', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: gameMatchSystem(input.target) },
            { role: 'user', content: gameMatchUserPrompt(input) },
          ],
          true,
        );
        return { value: parseJudgement(value, input.candidates.length), usage };
      });
    },

    extractEarnings(input: {
      company: string;
      segment: string | null;
      title: string;
      disclosedOn: string;
      text: string;
    }): Promise<ExtractedEarnings> {
      return track('earnings', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            { role: 'system', content: EARNINGS_SYSTEM },
            { role: 'user', content: earningsUserPrompt(input) },
          ],
          true,
        );
        return { value: ExtractedEarnings.parse(parseModelJson(value)), usage };
      });
    },

    classifyOssProjects(
      repos: readonly {
        fullName: string;
        description: string | null;
        language: string | null;
        topics: readonly string[];
      }[],
    ): Promise<({ category: OssCategory | null; descriptionZh: string } | undefined)[]> {
      return track('oss', config.chatModel, null, async () => {
        const { value, usage } = await chat(
          [
            {
              role: 'system',
              content: ossSystemPrompt(
                OSS_CATEGORIES.map((slug) => ({
                  slug,
                  name: OSS_CATEGORY_LABELS[slug],
                  hint: OSS_CATEGORY_HINTS[slug],
                })),
              ),
            },
            { role: 'user', content: ossUserPrompt(repos) },
          ],
          true,
        );
        const parsed = OssJson.parse(parseModelJson(value));
        const byIndex = new Map(parsed.projects.map((project) => [project.id - 1, project]));
        return {
          value: repos.map((_, index) => {
            const project = byIndex.get(index);
            if (!project) return undefined;
            const category = OSS_CATEGORIES.find((slug) => slug === project.category) ?? null;
            return { category, descriptionZh: project.descriptionZh.trim() };
          }),
          usage,
        };
      });
    },

    embed(itemId: number | null, text: string): Promise<number[]> {
      return track('embed', config.embeddingModel, itemId, async () => {
        const response = await client.embeddings.create({
          model: config.embeddingModel,
          input: text,
        });
        const vector = response.data[0]?.embedding;
        if (!vector) throw new Error('向量接口没有返回结果');
        return { value: vector, usage: { prompt_tokens: response.usage?.prompt_tokens } };
      });
    },
  };
}

export function parseAnalysis(content: string, domainSlugs: readonly string[]): ItemAnalysis {
  const raw = AnalysisJson.parse(parseModelJson(content));
  return ItemAnalysis.parse({
    language: raw.language.toLowerCase().slice(0, 8) || 'und',
    titleZh: raw.title_zh.trim(),
    summaryZh: raw.summary_zh.trim(),
    keyPoints: raw.key_points
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 5),
    domains: [...new Set(raw.domains.map((d) => d.toLowerCase()))].filter((d) =>
      domainSlugs.includes(d),
    ),
    importance: Math.max(0, Math.min(100, Math.round(raw.importance))),
    importanceReason: raw.importance_reason.trim(),
    games: parseGames(raw.games),
  });
}

function parseGames(raw: readonly unknown[]): GameMention[] {
  const seen = new Set<string>();
  return raw
    .flatMap((entry) => {
      const parsed = GameJson.safeParse(entry);
      if (!parsed.success) return [];
      const name = parsed.data.name.trim();
      const key = gameNameKey(name);
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [
        GameMention.parse({
          name,
          nameZh: parsed.data.name_zh?.trim() || null,
          steamAppId: steamAppId(parsed.data.steam_appid),
          main: mainFlag(parsed.data.main),
        }),
      ];
    })
    .slice(0, MAX_ITEM_GAMES);
}

export function parseJudgement(content: string, candidateCount: number): number | null {
  const { match } = JudgeJson.parse(parseModelJson(content));
  return match >= 1 && match <= candidateCount ? match - 1 : null;
}

export function parseBrief(content: string, sections: readonly BriefSection[]): BriefDraft {
  const raw = BriefJson.parse(parseModelJson(content));
  const seen = new Set<number>();
  const entries = sections.flatMap((section) => {
    const picked = raw.sections.filter((s) => s.domain === section.slug).flatMap((s) => s.entries);
    return picked
      .flatMap(({ id, comment }) => {
        const index = id - 1;
        if (!section.candidates.includes(index) || seen.has(index) || !comment.trim()) return [];
        seen.add(index);
        return [{ domain: section.slug, index, comment: comment.trim() }];
      })
      .slice(0, section.limit);
  });
  if (entries.length === 0) throw new Error('简报没有选出任何事件');
  return { intro: raw.intro.trim(), entries };
}

export function chunkByParagraph(text: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length + 2 > maxChars) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  if (current) chunks.push(current);
  return chunks;
}

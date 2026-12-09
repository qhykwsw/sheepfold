import type { AaMediaArena, ArenaEntry, LlmBenchmark } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const API = 'https://artificialanalysis.ai/api/v2';

const MEDIA_SLUGS: Record<AaMediaArena, string> = {
  text_to_image: 'text-to-image',
  image_editing: 'image-editing',
  text_to_video: 'text-to-video',
  image_to_video: 'image-to-video',
  text_to_speech: 'text-to-speech',
};

// 页数设上限，接口出错时不会一直翻页耗光额度
const MAX_LLM_PAGES = 10;

// AA 用 0 表示没测过
const measured = z
  .number()
  .nullish()
  .transform((value) => (value && value > 0 ? value : null));
const Creator = z.object({ id: z.string().optional(), name: z.string() }).nullish();

const LlmResponse = z.object({
  pagination: z.object({ has_more: z.boolean() }).nullish(),
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      model_creator: Creator,
      evaluations: z.record(z.string(), z.number().nullable()).nullish(),
      pricing: z
        .object({
          price_1m_blended_3_to_1: measured,
          price_1m_input_tokens: measured,
          price_1m_output_tokens: measured,
        })
        .nullish(),
      performance: z
        .object({
          median_output_tokens_per_second: measured,
          median_time_to_first_token_seconds: measured,
        })
        .nullish(),
    }),
  ),
});

const MediaResponse = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      model_creator: Creator,
      elo: z.number(),
      ci_95: z.number().nullish(),
      rank: z.number().nullish(),
      samples: z.number().nullish(),
    }),
  ),
});

function parse<T>(schema: z.ZodType<T>, body: string, label: string): T {
  const parsed = schema.safeParse(JSON.parse(body));
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `Artificial Analysis ${label}接口结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data;
}

function blendedPrice(input: number | null, output: number | null) {
  return input !== null && output !== null ? (3 * input + output) / 4 : null;
}

export function parseAaLlms(body: string, day: string): { rows: LlmBenchmark[]; hasMore: boolean } {
  const { data, pagination } = parse(LlmResponse, body, '大模型');
  const rows = data.map((model) => {
    const evaluations = model.evaluations ?? {};
    const pick = (key: string) => evaluations[key] ?? null;
    const priceInput = model.pricing?.price_1m_input_tokens ?? null;
    const priceOutput = model.pricing?.price_1m_output_tokens ?? null;
    return {
      day,
      modelId: model.id,
      name: model.name,
      creator: model.model_creator?.name ?? null,
      intelligenceIndex: pick('artificial_analysis_intelligence_index'),
      codingIndex: pick('artificial_analysis_coding_index'),
      mathIndex: pick('artificial_analysis_math_index'),
      priceBlended: model.pricing?.price_1m_blended_3_to_1 ?? blendedPrice(priceInput, priceOutput),
      priceInput,
      priceOutput,
      outputSpeed: model.performance?.median_output_tokens_per_second ?? null,
      timeToFirstToken: model.performance?.median_time_to_first_token_seconds ?? null,
    };
  });
  return { rows, hasMore: pagination?.has_more ?? false };
}

// 榜单没有发布日期，按抓取当天记一期
export function parseAaMedia(body: string, arena: AaMediaArena, day: string): ArenaEntry[] {
  const { data } = parse(MediaResponse, body, '媒体榜单');
  return [...data]
    .sort((a, b) => b.elo - a.elo)
    .map((model, index) => ({
      source: 'artificial_analysis' as const,
      arena,
      publishDate: day,
      rank: model.rank ?? index + 1,
      modelName: model.name,
      organization: model.model_creator?.name ?? null,
      license: null,
      rating: model.elo,
      ratingLower: model.ci_95 != null ? model.elo - model.ci_95 : null,
      ratingUpper: model.ci_95 != null ? model.elo + model.ci_95 : null,
      votes: model.samples ?? null,
    }));
}

export async function fetchAaLlms(ctx: FetchContext, apiKey: string, day: string) {
  const rows: LlmBenchmark[] = [];
  for (let page = 1; page <= MAX_LLM_PAGES; page++) {
    const body = await httpGetText(`${API}/language/models/free?page=${page}`, ctx, {
      'x-api-key': apiKey,
    });
    const result = parseAaLlms(body, day);
    rows.push(...result.rows);
    if (!result.hasMore) return rows;
  }
  throw new SourceFetchError(
    'invalid',
    `Artificial Analysis 大模型列表超过 ${MAX_LLM_PAGES} 页，接口可能变了`,
  );
}

export async function fetchAaMedia(
  arena: AaMediaArena,
  ctx: FetchContext,
  apiKey: string,
  day: string,
): Promise<ArenaEntry[]> {
  const body = await httpGetText(`${API}/media/${MEDIA_SLUGS[arena]}/models/free`, ctx, {
    'x-api-key': apiKey,
  });
  return parseAaMedia(body, arena, day);
}

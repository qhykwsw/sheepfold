import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetFile, httpGetText, type FetchContext } from '../http';

const API = 'https://api.rawg.io/api';
const COVER_WIDTH = 640;

const SearchPage = z.object({
  results: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      slug: z.string(),
      released: z.string().nullish(),
      background_image: z.string().nullish(),
      platforms: z.array(z.object({ platform: z.object({ name: z.string() }) })).nullish(),
    }),
  ),
});

export interface RawgGame {
  id: number;
  name: string;
  released: string | null;
  platforms: string[];
  imageUrl: string | null;
  url: string;
}

export function parseRawgSearch(body: string): RawgGame[] {
  const page = SearchPage.safeParse(JSON.parse(body));
  if (!page.success) throw new SourceFetchError('invalid', 'RAWG 搜索接口的返回结构变了');
  return page.data.results.map((game) => ({
    id: game.id,
    name: game.name.trim(),
    released: game.released ?? null,
    platforms: (game.platforms ?? []).map((p) => p.platform.name),
    imageUrl: game.background_image ?? null,
    url: `https://rawg.io/games/${game.slug}`,
  }));
}

export async function searchRawgGames(
  name: string,
  apiKey: string,
  ctx: FetchContext,
): Promise<RawgGame[]> {
  const query = new URLSearchParams({ key: apiKey, search: name, page_size: '8' });
  return parseRawgSearch(await httpGetText(`${API}/games?${query.toString()}`, ctx));
}

export function rawgResizedUrl(imageUrl: string, width = COVER_WIDTH): string {
  return imageUrl.replace(/\/media\/(?!resize\/|crop\/)/, `/media/resize/${width}/-/`);
}

// rawg.io 的图片在国内打不开，所以下载缩好的版本存进库里自己提供
export async function downloadRawgImage(
  imageUrl: string,
  ctx: FetchContext,
): Promise<{ contentType: string; data: Buffer }> {
  const { contentType, data } = await httpGetFile(rawgResizedUrl(imageUrl), ctx);
  if (!contentType?.startsWith('image/') || data.length === 0) {
    throw new SourceFetchError('invalid', `RAWG 的图不是图片：${contentType ?? '没有内容类型'}`);
  }
  return { contentType, data };
}

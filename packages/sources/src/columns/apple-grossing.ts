import { MOBILE_CHART_SIZE, type MobileGame, type MobileGameRank } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const CHART_URL = `https://itunes.apple.com/cn/rss/topgrossingapplications/limit=${MOBILE_CHART_SIZE}/genre=6014/json`;
// lookup 接口一次最多查这么多个 id
const LOOKUP_BATCH = 100;

const label = z.object({ label: z.string() });
const Entry = z.object({
  id: z.object({ label: z.string(), attributes: z.object({ 'im:id': z.string() }) }),
  'im:name': label,
  'im:artist': label.optional(),
  'im:image': z.array(label).optional(),
});
const Chart = z.object({ feed: z.object({ entry: z.array(Entry).default([]) }) });

const appUrl = (url: string) => url.replace(/\?.*$/, '');

export function parseAppleGrossingChart(body: string): {
  games: MobileGame[];
  ranks: MobileGameRank[];
} {
  const parsed = Chart.safeParse(JSON.parse(body));
  if (!parsed.success) throw new SourceFetchError('invalid', '苹果畅销榜的结构变了');
  const games = parsed.data.feed.entry.map((entry) => ({
    appId: entry.id.attributes['im:id'],
    name: entry['im:name'].label.trim(),
    publisher: entry['im:artist']?.label.trim() || null,
    // 最后一张是最大的图标
    iconUrl: entry['im:image']?.at(-1)?.label ?? null,
    url: appUrl(entry.id.label),
  }));
  return { games, ranks: games.map((game, index) => ({ appId: game.appId, rank: index + 1 })) };
}

export async function fetchAppleGrossingChart(ctx: FetchContext) {
  return parseAppleGrossingChart(await httpGetText(CHART_URL, ctx));
}

const Lookup = z.object({
  results: z.array(
    z.object({
      trackId: z.number(),
      trackName: z.string(),
      artistName: z.string().nullish(),
      artworkUrl100: z.string().nullish(),
      trackViewUrl: z.string().nullish(),
    }),
  ),
});

export function parseAppleLookup(body: string): MobileGame[] {
  const parsed = Lookup.safeParse(JSON.parse(body));
  if (!parsed.success) throw new SourceFetchError('invalid', '苹果应用查询接口的结构变了');
  return parsed.data.results.map((app) => ({
    appId: String(app.trackId),
    name: app.trackName.trim(),
    publisher: app.artistName?.trim() || null,
    iconUrl: app.artworkUrl100 ?? null,
    url: app.trackViewUrl ? appUrl(app.trackViewUrl) : null,
  }));
}

export async function lookupAppleApps(
  appIds: readonly string[],
  ctx: FetchContext,
): Promise<MobileGame[]> {
  const found: MobileGame[] = [];
  for (let start = 0; start < appIds.length; start += LOOKUP_BATCH) {
    const ids = appIds.slice(start, start + LOOKUP_BATCH).join(',');
    found.push(
      ...parseAppleLookup(
        await httpGetText(`https://itunes.apple.com/lookup?id=${ids}&country=cn`, ctx),
      ),
    );
  }
  return found;
}

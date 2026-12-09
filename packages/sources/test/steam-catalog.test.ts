import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchSteamCatalog, type SteamCatalogFetchOptions } from '../src/columns/steam-catalog';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/steam-catalog/${name}`, import.meta.url), 'utf8');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function steam(override?: (url: URL, body: QueryBody) => Response | undefined) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.includes('GetTagList')) return new Response(fixture('tags.json'));
    const body = JSON.parse(url.searchParams.get('input_json') ?? '{}') as QueryBody;
    const replaced = override?.(url, body);
    if (replaced) return replaced;
    if (url.pathname.includes('GetItems')) return new Response(fixture('english-names.json'));
    const page = body.query.filters.type_filters.include_demos
      ? 'demos.json'
      : body.context.country_code === 'CN'
        ? 'cn-games.json'
        : 'us-games.json';
    const data = JSON.parse(fixture(page));
    data.response.store_items = data.response.store_items.slice(
      body.query.start,
      body.query.start + body.query.count,
    );
    return json(data);
  });
}

interface QueryBody {
  query: { start: number; count: number; filters: { type_filters: Record<string, boolean> } };
  context: { country_code: string };
}

const fast: SteamCatalogFetchOptions = { minIntervalMs: 0, retryDelaysMs: [0, 0] };
const fetchWith = (fetch: ReturnType<typeof steam>, options: SteamCatalogFetchOptions = fast) =>
  fetchSteamCatalog(
    { rsshubBaseUrl: 'http://rsshub.test', fetch: fetch as unknown as typeof fetch },
    options,
  );

describe('Steam 游戏库', () => {
  it('国区为准，美区补英文名和美元价；只在美区可见的也收，Demo 归到本体', async () => {
    const { apps, stats } = await fetchWith(steam());
    expect(stats).toEqual({
      requests: 5,
      retries: 0,
      cnGames: 11,
      usOnlyGames: 1,
      demos: 2,
      demosMerged: 1,
      pageGaps: 0,
    });
    const byId = new Map(apps.map((app) => [app.appId, app]));
    expect(apps.map((app) => app.appId)).toEqual([
      10, 730, 34330, 1145360, 1808500, 2868840, 4529420, 5113550, 5113930, 5114950, 5159870,
      5175310,
    ]);

    expect(byId.get(5175310)).toMatchObject({
      name: '我带过的最差一届',
      nameEn: 'Worst Class Ever',
      nameKeys: ['我带过的最差一届', 'worstclassever'],
      developers: ['Funcore Games'],
      publishers: ['2P Games', 'Elegoose Games'],
      releasedOn: '2026-11-09',
      releaseText: null,
      comingSoon: false,
      reviewCount: 3818,
      reviewPositive: 95,
      priceCny: 2800,
      priceUsd: 699,
      cnAvailable: true,
    });
    expect(byId.get(10)?.tags.slice(0, 2)).toEqual(['动作', '第一人称射击']);
    expect(byId.get(1145360)).toMatchObject({
      priceCny: 2300,
      discountPct: 75,
      releasedOn: '2020-09-17',
      platforms: ['windows', 'mac', 'steamdeck'],
    });
    expect(byId.get(730)).toMatchObject({ priceCny: 0, priceUsd: 0, discountPct: 0 });
    expect(byId.get(2868840)).toMatchObject({ earlyAccess: true, releasedOn: '2026-03-05' });
    expect(byId.get(34330)).toMatchObject({
      name: '全面战争：幕府将军2',
      nameEn: 'Total War: SHOGUN 2',
      reviewPositive: null,
    });

    expect(byId.get(4529420)).toMatchObject({
      comingSoon: true,
      earlyAccess: true,
      releasedOn: null,
      releaseText: '2026 年',
      demoAppIds: [4652740],
    });
    expect(byId.get(5113550)).toMatchObject({ releasedOn: null, releaseText: '2027 年第一季度' });
    expect(byId.get(5113930)).toMatchObject({ releasedOn: null, releaseText: '2026 年 12 月' });
    expect(byId.get(5114950)).toMatchObject({ releasedOn: '2026-12-08', releaseText: null });
    expect(byId.get(5159870)).toMatchObject({
      releaseText: '即将推出',
      nameEn: 'Needle In A Haystack Simulator',
      priceCny: null,
      priceUsd: null,
    });
    expect(byId.get(1808500)).toMatchObject({
      name: 'ARC Raiders',
      nameEn: 'ARC Raiders',
      priceCny: null,
      cnAvailable: false,
    });
    expect(byId.get(1808500)?.priceUsd).toBeGreaterThan(0);
  });

  it('小页翻页：页间重叠的部分只收一次，结果和一页取完一样', async () => {
    const whole = await fetchWith(steam());
    const paged = await fetchWith(steam(), { ...fast, pageSize: 4, pageOverlap: 1 });
    expect(paged.apps).toEqual(whole.apps);
    expect(paged.stats.pageGaps).toBe(0);
  });

  it('5xx 和超时重试，4xx 不重试', async () => {
    let failed = false;
    const flaky = steam((url, body) => {
      if (url.pathname.includes('Query') && body.context.country_code === 'CN' && !failed) {
        failed = true;
        return new Response('busy', { status: 503 });
      }
    });
    const { stats } = await fetchWith(flaky);
    expect(stats.retries).toBe(1);

    const rejected = steam((url) =>
      url.pathname.includes('Query') ? new Response('bad', { status: 400 }) : undefined,
    );
    await expect(fetchWith(rejected)).rejects.toThrow(/国区游戏在 start=0 处失败：HTTP 400/);
    expect(rejected).toHaveBeenCalledTimes(2);
  });

  it('还没翻完就少给了条目，重试后仍然这样就整遍失败，免得把没抓到的当成下架', async () => {
    const short = steam((url, body) => {
      if (!url.pathname.includes('Query') || body.context.country_code !== 'US') return;
      const data = JSON.parse(fixture('us-games.json'));
      data.response.metadata.total_matching_records = 5000;
      return json(data);
    });
    await expect(fetchWith(short)).rejects.toThrow(/美区游戏在 start=0 处失败：只返回了 11 条/);
  });
});

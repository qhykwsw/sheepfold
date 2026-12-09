import type { Giveaway } from '@sheepfold/domain';
import { z } from 'zod';
import { SourceFetchError } from '../errors';
import { httpGetText, type FetchContext } from '../http';

const EPIC_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN';
const GAMERPOWER_URL = 'https://www.gamerpower.com/api/giveaways?type=game';

const Offer = z.object({
  startDate: z.string(),
  endDate: z.string(),
  discountSetting: z.object({ discountPercentage: z.number() }).optional(),
});
const OfferGroups = z.array(z.object({ promotionalOffers: z.array(Offer) })).default([]);

const EpicResponse = z.object({
  data: z.object({
    Catalog: z.object({
      searchStore: z.object({
        elements: z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            description: z.string().nullish(),
            productSlug: z.string().nullish(),
            offerMappings: z.array(z.object({ pageSlug: z.string() })).nullish(),
            catalogNs: z
              .object({ mappings: z.array(z.object({ pageSlug: z.string() })).nullish() })
              .nullish(),
            keyImages: z.array(z.object({ type: z.string(), url: z.string() })).default([]),
            price: z
              .object({
                totalPrice: z.object({
                  fmtPrice: z.object({ originalPrice: z.string() }).optional(),
                }),
              })
              .nullish(),
            promotions: z
              .object({
                promotionalOffers: OfferGroups,
                upcomingPromotionalOffers: OfferGroups,
              })
              .nullish(),
          }),
        ),
      }),
    }),
  }),
});

export function parseEpicFreeGames(body: string): Giveaway[] {
  const parsed = EpicResponse.safeParse(JSON.parse(body));
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `Epic 接口结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data.data.Catalog.searchStore.elements.flatMap((element) => {
    const offers = [
      ...(element.promotions?.promotionalOffers ?? []),
      ...(element.promotions?.upcomingPromotionalOffers ?? []),
    ]
      .flatMap((group) => group.promotionalOffers)
      .filter((offer) => offer.discountSetting?.discountPercentage === 0);
    const slug =
      element.productSlug ||
      element.offerMappings?.[0]?.pageSlug ||
      element.catalogNs?.mappings?.[0]?.pageSlug;
    if (!slug) return [];
    const image =
      element.keyImages.find((i) => i.type === 'OfferImageWide') ??
      element.keyImages.find((i) => i.type === 'Thumbnail') ??
      element.keyImages[0];
    return offers.map((offer) => ({
      source: 'epic' as const,
      externalId: `${element.id}:${offer.startDate}`,
      title: element.title.replace(/^《(.+)》$/, '$1'),
      platforms: 'Epic Games Store',
      worth: element.price?.totalPrice.fmtPrice?.originalPrice ?? null,
      imageUrl: image?.url ?? null,
      url: `https://store.epicgames.com/zh-CN/p/${slug.replace(/\/home$/, '')}`,
      description: element.description ?? null,
      startsAt: new Date(offer.startDate),
      endsAt: new Date(offer.endDate),
    }));
  });
}

const GamerPowerResponse = z.array(
  z.object({
    id: z.number(),
    title: z.string(),
    worth: z.string(),
    image: z.string(),
    description: z.string(),
    open_giveaway_url: z.string(),
    published_date: z.string(),
    platforms: z.string(),
    end_date: z.string(),
  }),
);

// GamerPower 的时间是 UTC
const gamerPowerTime = (value: string) =>
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? new Date(`${value.replace(' ', 'T')}Z`)
    : null;

// Epic 的直接从 Epic 取，这里跳过
export function parseGamerPower(body: string): Giveaway[] {
  const parsed = GamerPowerResponse.safeParse(JSON.parse(body));
  if (!parsed.success) {
    throw new SourceFetchError(
      'invalid',
      `GamerPower 接口结构变了：${parsed.error.message.slice(0, 300)}`,
    );
  }
  return parsed.data
    .filter((g) => !g.platforms.includes('Epic Games Store'))
    .map((g) => ({
      source: 'gamerpower' as const,
      externalId: String(g.id),
      title: g.title.replace(/\s+(Giveaway|Key Giveaway)$/i, ''),
      platforms: g.platforms,
      worth: g.worth === 'N/A' ? null : g.worth,
      imageUrl: g.image,
      url: g.open_giveaway_url,
      description: g.description,
      startsAt: gamerPowerTime(g.published_date),
      endsAt: gamerPowerTime(g.end_date),
    }));
}

export async function fetchGiveaways(ctx: FetchContext) {
  const [epic, gamerpower] = await Promise.all([
    httpGetText(EPIC_URL, ctx).then(parseEpicFreeGames),
    httpGetText(GAMERPOWER_URL, ctx).then(parseGamerPower),
  ]);
  return { epic, gamerpower };
}

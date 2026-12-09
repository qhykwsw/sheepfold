export const STEAM_PLATFORMS = ['windows', 'mac', 'linux', 'steamdeck'] as const;
export type SteamPlatform = (typeof STEAM_PLATFORMS)[number];

export interface SteamCatalogApp {
  appId: number;
  name: string;
  nameEn: string | null;
  nameKeys: string[];
  developers: string[];
  publishers: string[];
  tags: string[];
  releasedOn: string | null;
  releaseText: string | null;
  comingSoon: boolean;
  earlyAccess: boolean;
  reviewCount: number;
  reviewPositive: number | null;
  platforms: SteamPlatform[];
  priceCny: number | null;
  priceUsd: number | null;
  discountPct: number;
  cnAvailable: boolean;
  demoAppIds: number[];
}

export const STEAM_APP_EVENT_KINDS = [
  'added',
  'released',
  'release_changed',
  'early_access_ended',
  'removed',
] as const;
export type SteamAppEventKind = (typeof STEAM_APP_EVENT_KINDS)[number];

export const STEAM_TAG_COUNT = 20;

export const STEAM_MIN_REVIEWS_FOR_RATING = 10;

// 免得接口抽风把一大片标成下架
export const STEAM_MAX_REMOVED_RATIO = 0.1;

export function steamStoreUrl(appId: number): string {
  return `https://store.steampowered.com/app/${appId}/`;
}
